from django.db.models import Q
from rest_framework import permissions, status
from rest_framework.response import Response
from rest_framework.views import APIView

from accounts.models import User
from .models import NewsPost
from .serializers import NewsPostCreateUpdateSerializer, NewsPostSerializer


class IsAdminRole(permissions.BasePermission):
    def has_permission(self, request, _view):
        return bool(
            request.user
            and request.user.is_authenticated
            and request.user.role == User.Role.ADMIN
        )


class PublicNewsListView(APIView):
    permission_classes = [permissions.AllowAny]

    def get(self, request):
        limit_raw = request.query_params.get("limit", "20")
        search = str(request.query_params.get("q", "")).strip()
        category = str(request.query_params.get("category", "")).strip()
        content_type = str(request.query_params.get("content_type", "")).strip()
        tag = str(request.query_params.get("tag", "")).strip().lower()

        try:
            limit = max(1, min(int(limit_raw), 100))
        except ValueError:
            limit = 20

        queryset = NewsPost.objects.filter(is_published=True).select_related("author")
        if category and category != "all":
            queryset = queryset.filter(category=category)
        if content_type and content_type != "all":
            queryset = queryset.filter(content_type=content_type)
        if tag:
            queryset = queryset.filter(tags__contains=[tag])
        if search:
            queryset = queryset.filter(
                Q(title__icontains=search)
                | Q(excerpt__icontains=search)
                | Q(content__icontains=search)
                | Q(source_name__icontains=search)
            )

        posts = queryset[:limit]
        return Response({"results": NewsPostSerializer(posts, many=True).data})


class PublicNewsDetailView(APIView):
    permission_classes = [permissions.AllowAny]

    def get(self, _request, slug):
        post = NewsPost.objects.select_related("author").filter(slug=slug, is_published=True).first()
        if post is None:
            return Response({"detail": "News post not found."}, status=status.HTTP_404_NOT_FOUND)
        return Response(NewsPostSerializer(post).data)


class PublicNewsTaxonomyView(APIView):
    permission_classes = [permissions.AllowAny]

    def get(self, _request):
        return Response(
            {
                "categories": [
                    {"value": value, "label": label}
                    for value, label in NewsPost.Category.choices
                ],
                "content_types": [
                    {"value": value, "label": label}
                    for value, label in NewsPost.ContentType.choices
                ],
            }
        )


class AdminNewsListCreateView(APIView):
    permission_classes = [permissions.IsAuthenticated, IsAdminRole]

    def get(self, request):
        search = str(request.query_params.get("q", "")).strip()
        category = str(request.query_params.get("category", "")).strip()
        content_type = str(request.query_params.get("content_type", "")).strip()
        queryset = NewsPost.objects.select_related("author").all()
        if category and category != "all":
            queryset = queryset.filter(category=category)
        if content_type and content_type != "all":
            queryset = queryset.filter(content_type=content_type)
        if search:
            queryset = queryset.filter(
                Q(title__icontains=search)
                | Q(excerpt__icontains=search)
                | Q(content__icontains=search)
                | Q(source_name__icontains=search)
            )
        return Response({"results": NewsPostSerializer(queryset[:300], many=True).data})

    def post(self, request):
        serializer = NewsPostCreateUpdateSerializer(data=request.data, context={"request": request})
        serializer.is_valid(raise_exception=True)
        post = serializer.save()
        return Response(NewsPostSerializer(post).data, status=status.HTTP_201_CREATED)


class AdminNewsDetailView(APIView):
    permission_classes = [permissions.IsAuthenticated, IsAdminRole]

    def get_object(self, news_id):
        return NewsPost.objects.filter(id=news_id).first()

    def patch(self, request, news_id):
        post = self.get_object(news_id)
        if post is None:
            return Response({"detail": "News post not found."}, status=status.HTTP_404_NOT_FOUND)

        serializer = NewsPostCreateUpdateSerializer(
            post,
            data=request.data,
            partial=True,
            context={"request": request},
        )
        serializer.is_valid(raise_exception=True)
        updated = serializer.save()
        return Response(NewsPostSerializer(updated).data)

    def delete(self, _request, news_id):
        post = self.get_object(news_id)
        if post is None:
            return Response({"detail": "News post not found."}, status=status.HTTP_404_NOT_FOUND)
        post.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)
