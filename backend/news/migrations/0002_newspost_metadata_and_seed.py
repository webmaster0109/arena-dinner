from datetime import datetime, timezone as dt_timezone

from django.db import migrations, models


NEWS_ITEMS = [
    {
        "slug": "bmps-2026-schedule-qualifiers-survival-finals",
        "title": "BMPS 2026 schedule locks in May qualifiers and June LAN finals",
        "category": "bgmi",
        "excerpt": "Krafton India Esports has mapped BMPS 2026 from May qualifiers through Survival, Semi Finals, Last Chance, and Grand Finals in June.",
        "content": (
            "Battlegrounds Mobile Pro Series 2026 is set to become the next major checkpoint in the Indian BGMI calendar. "
            "The event starts with qualifier rounds in May before moving into June stages that include Survival, Semi Finals, Last Chance, and Grand Finals.\n\n"
            "The schedule gives invited teams a longer route than a simple bracket, which should reward consistency and recovery. "
            "For fans, the headline is clear: BMPS 2026 now has a full route from online qualifiers to LAN pressure, with the final weekend positioned as a major national esports moment."
        ),
        "cover_image_url": "https://sdprodstorage.blob.core.windows.net/sd-cms-prod/featured-image/Free%20Fire%20x%20Gintama%20luck%20royale%20(3)-1777117353172.webp",
        "source_name": "Sportsdunia",
        "source_url": "https://www.sportsdunia.com/esports/bgmi-bmps-2026-schedule-announced/",
        "published_at": datetime(2026, 4, 25, 11, 54, tzinfo=dt_timezone.utc),
        "read_time_minutes": 3,
    },
    {
        "slug": "bmps-2026-prize-pool-pmwc-slot",
        "title": "BMPS 2026 prize pool reaches INR 2 crore with a PMWC slot at stake",
        "category": "bgmi",
        "excerpt": "BMPS 2026 will carry a INR 2 crore prize pool and a route to the PUBG Mobile World Cup for India's top BGMI roster.",
        "content": (
            "Krafton India Esports has confirmed BMPS 2026 as one of the most important BGMI events of the season, pairing a INR 2 crore prize pool with international qualification stakes.\n\n"
            "The tournament is expected to feature top Indian teams, making it more than a domestic trophy race. "
            "With a PMWC pathway attached, every stage now has direct consequences for India representation on the global mobile esports calendar."
        ),
        "cover_image_url": "https://sdprodstorage.blob.core.windows.net/sd-cms-prod/featured-image/FC%20Mobile%20A%20Nations%20Story%20Germany%20Event%20Guide%20(8)-1777053651686.webp",
        "source_name": "Sportsdunia",
        "source_url": "https://www.sportsdunia.com/esports/bgmi-bmps-2026-prizepool-announced/",
        "published_at": datetime(2026, 4, 24, 18, 22, tzinfo=dt_timezone.utc),
        "read_time_minutes": 2,
    },
    {
        "slug": "bmps-2026-teaser-road-to-ewc",
        "title": "Krafton teases BMPS 2026 as India's Road to EWC",
        "category": "bgmi",
        "excerpt": "The first BMPS 2026 teaser positions the tournament as the key Indian BGMI route toward the Esports World Cup.",
        "content": (
            "Krafton India Esports has released the first BMPS 2026 teaser, framing the event as a major pathway for Indian BGMI teams aiming at the Esports World Cup.\n\n"
            "The teaser arrives after BGIS and before the next phase of the national season. "
            "For teams, it signals that roster planning, role stability, and mid-year form will matter immediately as the official circuit shifts toward international qualification."
        ),
        "cover_image_url": "https://sdprodstorage.blob.core.windows.net/sd-cms-prod/featured-image/FC%2026%20TOTS%20Release%20Date%20H2-1776079385785.webp",
        "source_name": "Sportsdunia",
        "source_url": "https://www.sportsdunia.com/esports/bgmi-krafton-india-esports-reveals-bmps-2026-teaser/",
        "published_at": datetime(2026, 4, 13, 11, 39, tzinfo=dt_timezone.utc),
        "read_time_minutes": 2,
    },
    {
        "slug": "bgis-2026-grand-finals-chennai-prize-pool",
        "title": "BGIS 2026 grand finals head to Chennai with INR 4 crore prize pool",
        "category": "bgmi",
        "excerpt": "BGIS 2026 brings its final LAN to Chennai Trade Centre, with 16 teams chasing one of India's largest BGMI prize pools.",
        "content": (
            "BGIS 2026 has returned as a major Indian BGMI tournament, with the grand finals scheduled at Chennai Trade Centre and a INR 4 crore prize pool attached.\n\n"
            "The event blends open qualification and invited stages, giving both rising teams and established organizations a route to the final. "
            "With LAN pressure and a national audience, BGIS remains one of the most important proving grounds for the Indian mobile esports scene."
        ),
        "cover_image_url": "https://gamingonphone.com/wp-content/uploads/2025/12/Battlegrounds-Mobile-India-Series-BGIS-2026-cover.jpg",
        "source_name": "GamingonPhone",
        "source_url": "https://gamingonphone.com/esports/battlegrounds-mobile-india-series-bgis-2026/",
        "published_at": datetime(2026, 3, 14, 8, 0, tzinfo=dt_timezone.utc),
        "read_time_minutes": 4,
    },
    {
        "slug": "bgis-2026-wildcard-32-teams-final-semis-route",
        "title": "BGIS 2026 Wildcard gives 32 teams one last road to the semifinals",
        "category": "bgmi",
        "excerpt": "The BGIS Wildcard stage puts 32 teams into a round-robin fight for the final semifinal places.",
        "content": (
            "The BGIS 2026 Wildcard stage is designed as the last league checkpoint before the semifinals, with 32 teams competing for a limited set of qualification slots.\n\n"
            "The format keeps the pressure high because consistency across multiple matches matters more than a single standout result. "
            "Organizations such as K9 Esports, Nebula Esports, Infinix True Rippers, and other contenders entered the stage with LAN qualification still alive."
        ),
        "cover_image_url": "https://sdprodstorage.blob.core.windows.net/sd-cms-prod/featured-image/BGMI%204.2%20Guns%20Balance%20Changes%20(28)-1772468513926.webp",
        "source_name": "Sportsdunia",
        "source_url": "https://www.sportsdunia.com/esports/bgmi-bgis-2026-wildcard-teams-schedule-and-format",
        "published_at": datetime(2026, 3, 2, 21, 37, tzinfo=dt_timezone.utc),
        "read_time_minutes": 3,
    },
    {
        "slug": "free-fire-2026-esports-roadmap-ffws-ewc",
        "title": "Free Fire 2026 roadmap adds FFWS, EWC, regional circuits, and US expansion",
        "category": "free_fire",
        "excerpt": "Garena's 2026 Free Fire esports roadmap includes FFWS regional seasons, EWC 2026, Bangkok Global Finals, and a broader US circuit.",
        "content": (
            "Garena has outlined the Free Fire esports roadmap for 2026, with regional competitions feeding into international events across the season.\n\n"
            "The plan includes Free Fire at the Esports World Cup in Riyadh and the FFWS Global Finals in Bangkok, alongside regional FFWS seasons and a larger United States competitive push. "
            "The structure gives teams more defined stepping stones and makes the 2026 circuit easier for fans to follow from local events to global finals."
        ),
        "cover_image_url": "https://esportsinsider.com/wp-content/uploads/2026/01/free-fire-2026-esports-roadmap-large.jpeg",
        "source_name": "Esports Insider",
        "source_url": "https://esportsinsider.com/2026/01/free-fire-2026-esports-roadmap",
        "published_at": datetime(2026, 1, 19, 9, 0, tzinfo=dt_timezone.utc),
        "read_time_minutes": 3,
    },
    {
        "slug": "cod-mobile-2026-esports-roadmap-world-championship",
        "title": "COD Mobile reveals 2026 esports roadmap from regional events to World Championship",
        "category": "cod_mobile",
        "excerpt": "Call of Duty: Mobile's 2026 roadmap runs from regional and community competitions into the World Championship season.",
        "content": (
            "Call of Duty: Mobile has opened its 2026 esports roadmap with a calendar that moves from community and regional tournaments toward the World Championship cycle.\n\n"
            "The roadmap includes multiplayer and battle royale competition, Garena Masters, Garena Elite Philippines, and a Summer Invitational with a $60,000 prize pool. "
            "The structure gives teams multiple ways to build form before the official regional qualifier window begins later in the year."
        ),
        "cover_image_url": "https://gamingonphone.com/wp-content/uploads/2026/03/Call-of-Duty-Mobile-esports-roadmap-2026-1.jpg",
        "source_name": "GamingonPhone",
        "source_url": "https://gamingonphone.com/esports/call-of-duty-mobile-announces-the-esports-roadmap-for-2026/",
        "published_at": datetime(2026, 3, 14, 8, 0, tzinfo=dt_timezone.utc),
        "read_time_minutes": 3,
    },
    {
        "slug": "cod-mobile-world-championship-2026-stage-1-rewards",
        "title": "COD Mobile World Championship 2026 Stage 1 rewards begin March 30",
        "category": "cod_mobile",
        "excerpt": "Stage 1 of COD Mobile World Championship 2026 adds ranked-match rewards as players start the first qualifying phase.",
        "content": (
            "The first stage of the Call of Duty: Mobile World Championship 2026 begins with participation rewards tied to ranked match play.\n\n"
            "Stage 1 focuses on accessibility: players can earn World Championship-themed items by playing ranked matches and hitting milestone requirements. "
            "The rewards program helps pull casual ranked players into the competitive funnel before regional qualification becomes more selective."
        ),
        "cover_image_url": "https://sdprodstorage.blob.core.windows.net/sd-cms-prod/cms-post/COD%20Mobile%20World%20Championship%20Stage%201%20rewards-1774648944459.webp",
        "source_name": "Sportsdunia",
        "source_url": "https://www.sportsdunia.com/esports/call-of-duty-mobile-world-championship-2026-stage-1-rewards/",
        "published_at": datetime(2026, 3, 27, 22, 2, tzinfo=dt_timezone.utc),
        "read_time_minutes": 2,
    },
]


def seed_news(apps, _schema_editor):
    NewsPost = apps.get_model("news", "NewsPost")
    for item in NEWS_ITEMS:
        NewsPost.objects.update_or_create(
            slug=item["slug"],
            defaults={
                **item,
                "is_published": True,
                "author": None,
            },
        )


def remove_seed_news(apps, _schema_editor):
    NewsPost = apps.get_model("news", "NewsPost")
    NewsPost.objects.filter(slug__in=[item["slug"] for item in NEWS_ITEMS]).delete()


class Migration(migrations.Migration):
    dependencies = [
        ("news", "0001_initial"),
    ]

    operations = [
        migrations.AddField(
            model_name="newspost",
            name="category",
            field=models.CharField(
                choices=[
                    ("bgmi", "BGMI"),
                    ("free_fire", "Free Fire"),
                    ("cod_mobile", "COD Mobile"),
                    ("general", "General"),
                ],
                default="general",
                max_length=32,
            ),
        ),
        migrations.AddField(
            model_name="newspost",
            name="source_name",
            field=models.CharField(blank=True, max_length=120, null=True),
        ),
        migrations.AddField(
            model_name="newspost",
            name="source_url",
            field=models.URLField(blank=True, null=True),
        ),
        migrations.AddField(
            model_name="newspost",
            name="read_time_minutes",
            field=models.PositiveSmallIntegerField(default=3),
        ),
        migrations.RunPython(seed_news, remove_seed_news),
    ]
