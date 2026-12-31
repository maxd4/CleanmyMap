"use client";

import { useAccountIdentityController, type AccountIdentityController } from "./account-identity-controller";
export { useAccountIdentityController, type AccountIdentityController } from "./account-identity-controller";
import type { UserIdentity } from "@/lib/authz";
import {
  AccountBadgeMenu,
  AccountRoleMenu,
} from "./account-identity-chip-menus";
import { ImuCrownMark } from "./imu-crown-mark";
export {
  MobileAccountMenu,
  MobileAccountMenuView,
} from "./account-identity-chip-menus";

type AccountIdentityChipProps = {
  identity: UserIdentity;
  controller?: AccountIdentityController;
};

export function AccountIdentityChipView({
  identity,
  controller,
}: {
  identity: UserIdentity;
  controller: AccountIdentityController;
}) {
  const {
    locale,
    handleActiveRoleMutation,
    isUpdatingProfile,
    profileError,
    hasPendingPromotionRequest,
    gamificationBadges,
    profileMenuGroups,
    profileOptions,
    isRoleMenuOpen,
    setIsRoleMenuOpen,
    isBadgeMenuOpen,
    setIsBadgeMenuOpen,
  } = controller;

  return (
    <div className="flex items-center gap-2">
      {identity.isImuOwner ? <ImuCrownMark /> : null}
      <AccountRoleMenu
        identity={identity}
        locale={locale}
        profileMenuGroups={profileMenuGroups}
        profileOptions={profileOptions}
        isOpen={isRoleMenuOpen}
        isUpdatingProfile={isUpdatingProfile}
        hasPendingPromotionRequest={hasPendingPromotionRequest}
        onOpenChange={(open) => {
          setIsRoleMenuOpen(open);
          if (open) {
            setIsBadgeMenuOpen(false);
          }
        }}
        onSelectProfile={handleActiveRoleMutation}
        onClose={() => setIsRoleMenuOpen(false)}
      />

      <AccountBadgeMenu
        badges={gamificationBadges}
        locale={locale}
        isOpen={isBadgeMenuOpen}
        onOpenChange={(open) => {
          setIsBadgeMenuOpen(open);
          if (open) {
            setIsRoleMenuOpen(false);
          }
        }}
      />

      {profileError ? (
        <span className="max-w-32 cmm-text-caption leading-tight text-rose-600" aria-live="polite">
          {profileError}
        </span>
      ) : null}
    </div>
  );
}

export function AccountIdentityChip({ identity, controller }: AccountIdentityChipProps) {
  const internalController = useAccountIdentityController(controller ? null : identity);
  return <AccountIdentityChipView identity={identity} controller={controller ?? internalController} />;
}
