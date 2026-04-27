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


class NewsPostSerializer(serializers.ModelSerializer):
    author_username = serializers.CharField(source="author.username", read_only=True)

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
            "source_name",
            "source_url",
            "read_time_minutes",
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


class NewsPostCreateUpdateSerializer(serializers.ModelSerializer):
    class Meta:
        model = NewsPost
        fields = [
            "title",
            "excerpt",
            "content",
            "cover_image_url",
            "category",
            "source_name",
            "source_url",
            "read_time_minutes",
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

        for field in ("excerpt", "content", "cover_image_url", "category", "source_name", "source_url", "read_time_minutes"):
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
