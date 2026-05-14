from django.conf import settings
from django.utils import timezone
from django.utils.text import slugify
from rest_framework import serializers

from .models import NewsPost


def _build_unique_slug(title: str, exclude_id=None) -> str:
    base_slug = slugify(title)[:200] or "news"
    candidate = base_slug
    suffix = 2

    while NewsPost.objects.filter(slug=candidate).exclude(id=exclude_id).exists():
        suffix_text = f"-{suffix}"
        candidate = f"{base_slug[: max(1, 200 - len(suffix_text))]}{suffix_text}"
        suffix += 1

    return candidate


def _absolute_news_url(slug: str) -> str:
    app_base = getattr(settings, "APP_BASE_URL", "http://localhost:5173").rstrip("/")
    return f"{app_base}/news/{slug}"


def _clean_tag(value: object) -> str:
    tag = str(value or "").strip().lower()
    tag = slugify(tag).replace("-", " ")
    return " ".join(tag.split())[:32]


class NewsPostSerializer(serializers.ModelSerializer):
    author_username = serializers.CharField(source="author.username", read_only=True)
    category_label = serializers.CharField(source="get_category_display", read_only=True)
    content_type_label = serializers.CharField(source="get_content_type_display", read_only=True)
    seo = serializers.SerializerMethodField()

    class Meta:
        model = NewsPost
        fields = [
            "id",
            "title",
            "slug",
            "excerpt",
            "content",
            "cover_image_url",
            "category",
            "category_label",
            "content_type",
            "content_type_label",
            "tags",
            "source_name",
            "source_url",
            "read_time_minutes",
            "seo_title",
            "seo_description",
            "canonical_url",
            "share_image_url",
            "seo",
            "is_published",
            "published_at",
            "author_username",
            "created_at",
            "updated_at",
        ]
        read_only_fields = [
            "id",
            "slug",
            "author_username",
            "created_at",
            "updated_at",
        ]

    def get_seo(self, obj: NewsPost) -> dict:
        title = (obj.seo_title or obj.title).strip()
        description = (obj.seo_description or obj.excerpt).strip()
        canonical_url = (obj.canonical_url or _absolute_news_url(obj.slug)).strip()
        image_url = (obj.share_image_url or obj.cover_image_url or "").strip() or None
        return {
            "title": title,
            "description": description,
            "canonical_url": canonical_url,
            "image_url": image_url,
            "type": "article",
            "content_type": obj.content_type,
            "content_type_label": obj.get_content_type_display(),
            "category": obj.category,
            "category_label": obj.get_category_display(),
            "tags": obj.tags if isinstance(obj.tags, list) else [],
            "published_at": obj.published_at,
            "updated_at": obj.updated_at,
        }


class NewsPostCreateUpdateSerializer(serializers.ModelSerializer):
    class Meta:
        model = NewsPost
        fields = [
            "title",
            "excerpt",
            "content",
            "cover_image_url",
            "category",
            "content_type",
            "tags",
            "source_name",
            "source_url",
            "read_time_minutes",
            "seo_title",
            "seo_description",
            "canonical_url",
            "share_image_url",
            "is_published",
            "published_at",
        ]

    def validate_title(self, value):
        value = value.strip()
        if not value:
            raise serializers.ValidationError("Title is required.")
        return value

    def validate_excerpt(self, value):
        value = value.strip()
        if not value:
            raise serializers.ValidationError("Excerpt is required.")
        return value

    def validate_content(self, value):
        value = value.strip()
        if not value:
            raise serializers.ValidationError("Content is required.")
        return value

    def validate_read_time_minutes(self, value):
        if value < 1 or value > 120:
            raise serializers.ValidationError("Read time must be between 1 and 120 minutes.")
        return value

    def validate_tags(self, value):
        if value in (None, ""):
            return []
        if not isinstance(value, list):
            raise serializers.ValidationError("Tags must be a list.")

        cleaned: list[str] = []
        seen: set[str] = set()
        for item in value:
            tag = _clean_tag(item)
            if not tag or tag in seen:
                continue
            cleaned.append(tag)
            seen.add(tag)
            if len(cleaned) >= 12:
                break
        return cleaned

    def validate_seo_title(self, value):
        if value in (None, ""):
            return None
        value = value.strip()
        if len(value) > 70:
            raise serializers.ValidationError("SEO title must be 70 characters or fewer.")
        return value

    def validate_seo_description(self, value):
        if value in (None, ""):
            return None
        value = value.strip()
        if len(value) > 180:
            raise serializers.ValidationError("SEO description must be 180 characters or fewer.")
        return value

    def create(self, validated_data):
        request = self.context.get("request")
        published = validated_data.get("is_published", False)
        published_at = validated_data.get("published_at")
        if published and published_at is None:
            validated_data["published_at"] = timezone.now()
        if not published:
            validated_data["published_at"] = None

        post = NewsPost.objects.create(
            author=request.user if request else None,
            slug=_build_unique_slug(validated_data["title"]),
            **validated_data,
        )
        return post

    def update(self, instance, validated_data):
        title = validated_data.get("title", instance.title).strip()
        if title != instance.title:
            instance.slug = _build_unique_slug(title, exclude_id=instance.id)
            instance.title = title

        for field in (
            "excerpt",
            "content",
            "cover_image_url",
            "category",
            "content_type",
            "tags",
            "source_name",
            "source_url",
            "read_time_minutes",
            "seo_title",
            "seo_description",
            "canonical_url",
            "share_image_url",
        ):
            if field in validated_data:
                value = validated_data[field]
                if isinstance(value, str):
                    value = value.strip()
                setattr(instance, field, value)

        if "is_published" in validated_data:
            next_published = bool(validated_data["is_published"])
            instance.is_published = next_published
            if next_published:
                instance.published_at = validated_data.get("published_at") or instance.published_at or timezone.now()
            else:
                instance.published_at = None
        elif "published_at" in validated_data and instance.is_published:
            instance.published_at = validated_data["published_at"]

        instance.save()
        return instance
