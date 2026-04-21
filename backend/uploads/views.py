from __future__ import annotations

from dataclasses import dataclass
from functools import lru_cache
from io import BytesIO
from pathlib import Path
import re
from typing import Any

from django.conf import settings
from django.core.exceptions import ImproperlyConfigured
from django.utils.text import slugify
from imagekitio import ImageKit
from PIL import Image, UnidentifiedImageError
from rest_framework import permissions, serializers, status
from rest_framework.parsers import FormParser, MultiPartParser
from rest_framework.response import Response
from rest_framework.views import APIView

MAX_UPLOAD_INPUT_BYTES = 15 * 1024 * 1024
MAX_UPLOAD_OUTPUT_BYTES = 1024 * 1024
FOLDER_RE = re.compile(r"^[A-Za-z0-9/_-]+$")

FORMAT_TO_EXTENSION = {
    "JPEG": "jpg",
    "PNG": "png",
    "WEBP": "webp",
    "ICO": "ico",
}


@dataclass
class ProcessedImage:
    content: bytes
    file_name: str
    width: int
    height: int
    original_size: int
    final_size: int
    content_type: str
    was_resized: bool


def _normalize_folder(folder: str) -> str:
    cleaned = folder.strip().strip("/")
    if not cleaned:
        return ""
    if not FOLDER_RE.fullmatch(cleaned):
        raise serializers.ValidationError(
            {"folder": "Folder can contain only letters, numbers, '-', '_' and '/'."}
        )
    return re.sub(r"/{2,}", "/", cleaned)


def _resolve_output_folder(user_folder: str) -> str:
    base_folder = settings.IMAGEKIT_UPLOAD_BASE_FOLDER or "/arenadinner"
    normalized_base = f"/{base_folder.strip('/')}" if base_folder.strip("/") else "/arenadinner"
    if not user_folder:
        return normalized_base
    return f"{normalized_base}/{user_folder}"


def _normalize_src(file_path: str) -> str:
    path = (file_path or "").strip()
    if not path:
        return ""
    return path if path.startswith("/") else f"/{path}"


def _serialize_image(image: Image.Image, output_format: str) -> bytes:
    save_kwargs: dict[str, Any] = {}
    working = image

    if output_format == "JPEG":
        if working.mode not in ("RGB", "L"):
            working = working.convert("RGB")
        save_kwargs = {"quality": 95, "optimize": True, "progressive": True}
    elif output_format == "PNG":
        save_kwargs = {"optimize": True, "compress_level": 9}
    elif output_format == "WEBP":
        save_kwargs = {"quality": 100, "method": 6}
    elif output_format == "ICO":
        save_kwargs = {}
    else:
        raise serializers.ValidationError({"file": "Unsupported image format."})

    buffer = BytesIO()
    working.save(buffer, format=output_format, **save_kwargs)
    return buffer.getvalue()


def _fit_image_under_limit(image: Image.Image, output_format: str) -> tuple[bytes, int, int, bool]:
    candidate = _serialize_image(image, output_format)
    if len(candidate) <= MAX_UPLOAD_OUTPUT_BYTES:
        return candidate, image.width, image.height, False

    working = image
    for _attempt in range(12):
        size_ratio = (MAX_UPLOAD_OUTPUT_BYTES / max(len(candidate), 1)) ** 0.5
        shrink = min(0.95, max(0.55, size_ratio * 0.95))
        next_width = max(1, int(working.width * shrink))
        next_height = max(1, int(working.height * shrink))
        if next_width == working.width and next_height == working.height:
            if next_width <= 1 and next_height <= 1:
                break
            next_width = max(1, next_width - 1)
            next_height = max(1, next_height - 1)

        if next_width == working.width and next_height == working.height:
            break

        working = working.resize((next_width, next_height), Image.Resampling.LANCZOS)
        candidate = _serialize_image(working, output_format)
        if len(candidate) <= MAX_UPLOAD_OUTPUT_BYTES:
            return candidate, working.width, working.height, True

    raise serializers.ValidationError(
        {
            "file": (
                "Image could not be reduced under 1MB while preserving high visual quality. "
                "Try uploading a smaller source image."
            )
        }
    )


def _build_file_name(raw_name: str, extension: str) -> str:
    stem = slugify(Path(raw_name).stem) if raw_name else ""
    if not stem:
        stem = "image"
    return f"{stem}.{extension}"


def _process_uploaded_image(uploaded_file) -> ProcessedImage:
    original_size = int(getattr(uploaded_file, "size", 0) or 0)
    if original_size <= 0:
        raise serializers.ValidationError({"file": "Uploaded image is empty."})
    if original_size > MAX_UPLOAD_INPUT_BYTES:
        raise serializers.ValidationError({"file": "Maximum upload size is 15MB."})

    raw_bytes = uploaded_file.read()
    if not raw_bytes:
        raise serializers.ValidationError({"file": "Uploaded image is empty."})

    try:
        with Image.open(BytesIO(raw_bytes)) as opened_image:
            opened_image.load()
            source_format = (opened_image.format or "").upper()
            if source_format not in FORMAT_TO_EXTENSION:
                raise serializers.ValidationError({"file": "Only JPG, PNG, WEBP, and ICO images are supported."})

            output_format = source_format
            content_type = "image/jpeg"
            if output_format == "PNG":
                content_type = "image/png"
            elif output_format == "WEBP":
                content_type = "image/webp"
            elif output_format == "ICO":
                content_type = "image/x-icon"

            base_image = opened_image.copy()
    except UnidentifiedImageError as exc:
        raise serializers.ValidationError({"file": "Invalid image file."}) from exc

    processed_bytes, width, height, was_resized = _fit_image_under_limit(base_image, output_format)
    file_name = _build_file_name(uploaded_file.name, FORMAT_TO_EXTENSION[output_format])

    return ProcessedImage(
        content=processed_bytes,
        file_name=file_name,
        width=width,
        height=height,
        original_size=original_size,
        final_size=len(processed_bytes),
        content_type=content_type,
        was_resized=was_resized,
    )


@lru_cache(maxsize=1)
def _imagekit_client() -> ImageKit:
    private_key = settings.IMAGEKIT_PRIVATE_KEY
    if not private_key:
        raise ImproperlyConfigured("IMAGEKIT_PRIVATE_KEY is not configured.")
    return ImageKit(private_key=private_key)


def _build_delivery_url(file_path: str, fallback_url: str | None) -> str:
    src = _normalize_src(file_path)
    url_endpoint = (settings.IMAGEKIT_URL_ENDPOINT or "").strip()

    if url_endpoint and src:
        return _imagekit_client().helper.build_url(
            url_endpoint=url_endpoint,
            src=src,
        )

    if fallback_url:
        return fallback_url

    raise ImproperlyConfigured(
        "Unable to build ImageKit delivery URL. Set IMAGEKIT_URL_ENDPOINT."
    )


class ImageUploadView(APIView):
    permission_classes = [permissions.IsAuthenticated]
    parser_classes = [MultiPartParser, FormParser]

    def post(self, request):
        file_obj = request.FILES.get("file")
        if file_obj is None:
            return Response({"detail": "file is required."}, status=status.HTTP_400_BAD_REQUEST)

        try:
            folder = _normalize_folder(str(request.data.get("folder", "") or ""))
            processed = _process_uploaded_image(file_obj)
            upload_folder = _resolve_output_folder(folder)

            result = _imagekit_client().files.upload(
                file=processed.content,
                file_name=processed.file_name,
                folder=upload_folder,
                use_unique_file_name=True,
            )
        except serializers.ValidationError:
            raise
        except ImproperlyConfigured as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_500_INTERNAL_SERVER_ERROR)
        except Exception as exc:  # noqa: BLE001
            return Response(
                {"detail": f"ImageKit upload failed: {exc}"},
                status=status.HTTP_502_BAD_GATEWAY,
            )

        try:
            file_url = _build_delivery_url(result.file_path, result.url)
        except ImproperlyConfigured as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_500_INTERNAL_SERVER_ERROR)

        return Response(
            {
                "url": file_url,
                "thumbnail_url": result.thumbnail_url,
                "file_id": result.file_id,
                "file_path": result.file_path,
                "width": result.width or processed.width,
                "height": result.height or processed.height,
                "size": result.size or processed.final_size,
                "original_size": processed.original_size,
                "was_resized": processed.was_resized,
                "content_type": processed.content_type,
            },
            status=status.HTTP_201_CREATED,
        )
