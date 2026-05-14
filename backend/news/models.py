import uuid

from django.conf import settings
from django.db import models


class NewsPost(models.Model):
    class Category(models.TextChoices):
        BGMI = "bgmi", "BGMI"
        FREE_FIRE = "free_fire", "Free Fire"
        COD_MOBILE = "cod_mobile", "COD Mobile"
        GENERAL = "general", "General"

    class ContentType(models.TextChoices):
        NEWS = "news", "News"
        GAME_GUIDE = "game_guide", "Game Guide"
        TOURNAMENT_RECAP = "tournament_recap", "Tournament Recap"
        WINNER_INTERVIEW = "winner_interview", "Winner Interview"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    author = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="news_posts",
    )
    title = models.CharField(max_length=220)
    slug = models.SlugField(max_length=240, unique=True)
    excerpt = models.CharField(max_length=400)
    content = models.TextField()
    cover_image_url = models.URLField(blank=True, null=True)
    category = models.CharField(max_length=32, choices=Category.choices, default=Category.GENERAL)
    content_type = models.CharField(max_length=32, choices=ContentType.choices, default=ContentType.NEWS)
    tags = models.JSONField(default=list, blank=True)
    source_name = models.CharField(max_length=120, blank=True, null=True)
    source_url = models.URLField(blank=True, null=True)
    read_time_minutes = models.PositiveSmallIntegerField(default=3)
    seo_title = models.CharField(max_length=70, blank=True, null=True)
    seo_description = models.CharField(max_length=180, blank=True, null=True)
    canonical_url = models.URLField(blank=True, null=True)
    share_image_url = models.URLField(blank=True, null=True)
    is_published = models.BooleanField(default=False)
    published_at = models.DateTimeField(blank=True, null=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["-published_at", "-created_at"]
        indexes = [
            models.Index(fields=["is_published", "-published_at"], name="news_pub_time_idx"),
            models.Index(fields=["is_published", "category", "-published_at"], name="news_pub_cat_time_idx"),
            models.Index(fields=["is_published", "content_type", "-published_at"], name="news_pub_type_time_idx"),
        ]

    def __str__(self):
        return self.title
