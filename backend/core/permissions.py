from rest_framework.permissions import BasePermission

from core.models import User


class HasBusinessContext(BasePermission):
    """Ensures every authenticated user belongs to an active business."""

    def has_permission(self, request, view) -> bool:
        return bool(
            request.user
            and request.user.is_authenticated
            and request.user.business_id is not None
        )


class IsOwner(HasBusinessContext):
    def has_permission(self, request, view) -> bool:
        return super().has_permission(request, view) and request.user.role == User.ROLE_OWNER


class IsOwnerOrManager(HasBusinessContext):
    def has_permission(self, request, view) -> bool:
        return super().has_permission(request, view) and request.user.role in {
            User.ROLE_OWNER,
            User.ROLE_MANAGER,
        }


class IsOwnerOrManagerForWrite(HasBusinessContext):
    """STAFF can read (GET/HEAD/OPTIONS), while OWNER/MANAGER can mutate."""

    def has_permission(self, request, view) -> bool:
        if not super().has_permission(request, view):
            return False
        if request.method in {"GET", "HEAD", "OPTIONS"}:
            return True
        return request.user.role in {User.ROLE_OWNER, User.ROLE_MANAGER}
