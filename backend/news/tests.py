from django.test import TestCase, override_settings
from django.utils import timezone
from rest_framework.test import APIClient

from accounts.models import User
from news.models import NewsPost
from tournaments.models import Tournament


@override_settings(APP_BASE_URL="https://arena.example")
class NewsSeoLayerTests(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.post = NewsPost.objects.create(
            title="Finals Winner Interview",
            slug="finals-winner-interview",
            excerpt="Champion captain explains how the final circle was won.",
            content="The winning team stayed patient and converted the final fight.",
            category=NewsPost.Category.BGMI,
            content_type=NewsPost.ContentType.WINNER_INTERVIEW,
            tags=["bgmi", "winner interview"],
            cover_image_url="https://cdn.example.com/cover.jpg",
            share_image_url="https://cdn.example.com/share.jpg",
            seo_title="BGMI Finals Winner Interview",
            seo_description="Read the BGMI finals winner interview and strategy breakdown.",
            is_published=True,
            published_at=timezone.now(),
        )
        NewsPost.objects.create(
            title="Draft Guide",
            slug="draft-guide",
            excerpt="Not published.",
            content="Draft body.",
            category=NewsPost.Category.GENERAL,
            content_type=NewsPost.ContentType.GAME_GUIDE,
            is_published=False,
        )

    def test_detail_returns_content_type_and_seo_metadata(self):
        response = self.client.get(f"/api/news/{self.post.slug}/")

        self.assertEqual(response.status_code, 200, response.content)
        self.assertEqual(response.data["content_type"], NewsPost.ContentType.WINNER_INTERVIEW)
        self.assertEqual(response.data["content_type_label"], "Winner Interview")
        self.assertEqual(response.data["tags"], ["bgmi", "winner interview"])
        self.assertEqual(response.data["seo"]["title"], "BGMI Finals Winner Interview")
        self.assertEqual(response.data["seo"]["image_url"], "https://cdn.example.com/share.jpg")
        self.assertEqual(response.data["seo"]["canonical_url"], "https://arena.example/news/finals-winner-interview")

    def test_public_list_filters_by_content_type_and_tag(self):
        response = self.client.get(
            "/api/news/",
            {"content_type": NewsPost.ContentType.WINNER_INTERVIEW, "tag": "bgmi"},
        )

        self.assertEqual(response.status_code, 200, response.content)
        self.assertEqual([item["slug"] for item in response.data["results"]], [self.post.slug])

    def test_taxonomy_endpoint_exposes_categories_and_content_types(self):
        response = self.client.get("/api/news/taxonomy/")

        self.assertEqual(response.status_code, 200, response.content)
        self.assertIn(
            {"value": NewsPost.ContentType.GAME_GUIDE, "label": "Game Guide"},
            response.data["content_types"],
        )
        self.assertIn({"value": NewsPost.Category.BGMI, "label": "BGMI"}, response.data["categories"])

    def test_sitemap_includes_published_news_and_public_tournaments(self):
        organizer = User.objects.create_user(
            email="seo-organizer@example.com",
            username="seo-organizer",
            password="StrongPass123!",
            role=User.Role.ORGANIZER,
        )
        tournament = Tournament.objects.create(
            organizer=organizer,
            title="SEO Open Cup",
            game=Tournament.GameType.BGMI,
            status=Tournament.Status.OPEN,
            team_size=Tournament.TeamSize.SQUAD,
            total_slots=16,
            is_private=False,
        )
        private_tournament = Tournament.objects.create(
            organizer=organizer,
            title="Private SEO Cup",
            game=Tournament.GameType.BGMI,
            status=Tournament.Status.OPEN,
            team_size=Tournament.TeamSize.SQUAD,
            total_slots=16,
            is_private=True,
        )

        response = self.client.get("/sitemap.xml")
        body = response.content.decode("utf-8")

        self.assertEqual(response.status_code, 200, response.content)
        self.assertIn("https://arena.example/news/finals-winner-interview", body)
        self.assertNotIn("https://arena.example/news/draft-guide", body)
        self.assertIn(f"https://arena.example/tournaments/{tournament.id}", body)
        self.assertNotIn(f"https://arena.example/tournaments/{private_tournament.id}", body)
