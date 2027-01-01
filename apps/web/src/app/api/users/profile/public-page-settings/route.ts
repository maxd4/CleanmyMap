import { NextResponse } from "next/server";
import { unauthorizedJsonResponse } from "@/lib/http/auth-responses";
import { handleApiError, parseJsonBodyWithValidation } from "@/lib/http/api-errors";
import { requireAuthenticatedAccess } from "@/lib/authz";
import { isOptionalConsentTreatmentAllowed } from "@/lib/minor-consent";
import { getUserOptionalConsentEligibility } from "@/lib/minor-consent-server";
import {
  getProfilePublicationSettings,
  saveProfilePublicationSettings,
} from "@/lib/profile-publication";
import { profilePublicationSettingsSchema } from "@/lib/profile-publication-contract";

// Publication settings and consent eligibility are identity-specific and must not persist in browser or shared caches.
const privateHeaders = { "Cache-Control": "private, no-store, max-age=0" };

export async function GET() {
  const access = await requireAuthenticatedAccess();
  if (!access.ok) return unauthorizedJsonResponse();
  try {
    const settings = await getProfilePublicationSettings(access.userId);
    const eligibility = await getUserOptionalConsentEligibility(access.userId);
    return NextResponse.json({
      settings,
      optionalTreatmentAllowed: isOptionalConsentTreatmentAllowed(eligibility),
    }, { headers: privateHeaders });
  } catch (error) {
    return handleApiError(error, "GET /api/users/profile/public-page-settings");
  }
}

export async function PATCH(request: Request) {
  const access = await requireAuthenticatedAccess();
  if (!access.ok) return unauthorizedJsonResponse();
  const parsed = await parseJsonBodyWithValidation(request, profilePublicationSettingsSchema);
  if (!parsed.ok) return parsed.response;
  const eligibility = await getUserOptionalConsentEligibility(access.userId);
  if (parsed.data.pageEnabled && !isOptionalConsentTreatmentAllowed(eligibility)) {
    return NextResponse.json({ error: "optional_treatment_not_allowed" }, { status: 403, headers: privateHeaders });
  }
  try {
    const settings = await saveProfilePublicationSettings(access.userId, parsed.data);
    return NextResponse.json({ status: "updated", settings }, { headers: privateHeaders });
  } catch (error) {
    return handleApiError(error, "PATCH /api/users/profile/public-page-settings");
  }
}
