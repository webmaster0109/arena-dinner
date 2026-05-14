from django.urls import path

from .views import (
    AdminNewsDetailView,
    AdminNewsListCreateView,
    PublicNewsDetailView,
    PublicNewsListView,
    PublicNewsTaxonomyView,
)

urlpatterns = [
    path("admin/", AdminNewsListCreateView.as_view(), name="news-admin-list-create"),
    path("admin/<uuid:news_id>/", AdminNewsDetailView.as_view(), name="news-admin-detail"),
    path("taxonomy/", PublicNewsTaxonomyView.as_view(), name="news-public-taxonomy"),
    path("", PublicNewsListView.as_view(), name="news-public-list"),
    path("<slug:slug>/", PublicNewsDetailView.as_view(), name="news-public-detail"),
]
