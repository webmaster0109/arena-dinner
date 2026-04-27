from django.contrib import admin

from .models import NewsPost


@admin.register(NewsPost)
class NewsPostAdmin(admin.ModelAdmin):
    list_display = (
        "title",
        "category",
        "source_name",
        "slug",
        "is_published",
        "published_at",
        "author",
        "updated_at",
    )
    list_filter = ("category", "is_published", "published_at", "created_at")
    search_fields = ("title", "slug", "excerpt", "content", "source_name", "source_url")
    readonly_fields = ("id", "created_at", "updated_at")
    prepopulated_fields = {"slug": ("title",)}
    ordering = ("-published_at", "-created_at")
