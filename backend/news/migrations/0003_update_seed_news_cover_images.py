from django.db import migrations


SOURCE_ALIGNED_IMAGES = {
    "bmps-2026-schedule-qualifiers-survival-finals": "https://sdprodstorage.blob.core.windows.net/sd-cms-prod/featured-image/Free%20Fire%20x%20Gintama%20luck%20royale%20(3)-1777117353172.webp",
    "bmps-2026-prize-pool-pmwc-slot": "https://sdprodstorage.blob.core.windows.net/sd-cms-prod/featured-image/FC%20Mobile%20A%20Nations%20Story%20Germany%20Event%20Guide%20(8)-1777053651686.webp",
    "bmps-2026-teaser-road-to-ewc": "https://sdprodstorage.blob.core.windows.net/sd-cms-prod/featured-image/FC%2026%20TOTS%20Release%20Date%20H2-1776079385785.webp",
    "bgis-2026-grand-finals-chennai-prize-pool": "https://gamingonphone.com/wp-content/uploads/2025/12/Battlegrounds-Mobile-India-Series-BGIS-2026-cover.jpg",
    "bgis-2026-wildcard-32-teams-final-semis-route": "https://sdprodstorage.blob.core.windows.net/sd-cms-prod/featured-image/BGMI%204.2%20Guns%20Balance%20Changes%20(28)-1772468513926.webp",
    "free-fire-2026-esports-roadmap-ffws-ewc": "https://esportsinsider.com/wp-content/uploads/2026/01/free-fire-2026-esports-roadmap-large.jpeg",
    "cod-mobile-2026-esports-roadmap-world-championship": "https://gamingonphone.com/wp-content/uploads/2026/03/Call-of-Duty-Mobile-esports-roadmap-2026-1.jpg",
    "cod-mobile-world-championship-2026-stage-1-rewards": "https://sdprodstorage.blob.core.windows.net/sd-cms-prod/cms-post/COD%20Mobile%20World%20Championship%20Stage%201%20rewards-1774648944459.webp",
}


def update_cover_images(apps, _schema_editor):
    NewsPost = apps.get_model("news", "NewsPost")
    for slug, image_url in SOURCE_ALIGNED_IMAGES.items():
        NewsPost.objects.filter(slug=slug).update(cover_image_url=image_url)


class Migration(migrations.Migration):
    dependencies = [
        ("news", "0002_newspost_metadata_and_seed"),
    ]

    operations = [
        migrations.RunPython(update_cover_images, migrations.RunPython.noop),
    ]
