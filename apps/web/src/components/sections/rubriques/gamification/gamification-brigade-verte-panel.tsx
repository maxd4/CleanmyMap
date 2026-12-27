"use client";

import { useState } from "react";
import useSWR from "swr";
import { Info, RefreshCw } from "lucide-react";
import { CmmButton } from "@/components/ui/cmm-button";
import { GamificationPanelLoading } from "./gamification-shell";
import { useGamificationPrivateIdentity } from "./gamification-identity";
import { GamificationBrigadeVerteAvailablePanel } from "./gamification-brigade-verte-available";

export type PublicProof = {
  actionId: string;
  actionDate: string;
  locationLabel: string;
  qualifiedAt: string;
};

export type BrigadeVerteApiResponse =
  | {
      status: "available";
      count: number;
      proofs: PublicProof[];
    }
  | {
      status: "error";
      message: string;
    };

/**
 * Validation runtime stricte et fail-closed du contrat DTO.
 * Toute incohérence (types, cardinalité != count, compteur hors [0, 2], doublons d'actionId)
 * bascule obligatoirement la réponse en état d'erreur pour prévenir tout 2/2 artificiel.
 */
export function validateBrigadeVerteApiResponse(data: unknown): BrigadeVerteApiResponse {
  if (!data || typeof data !== "object") {
    return {
      status: "error",
      message: "Réponse du service invalide ou vide.",
    };
  }

  const record = data as Record<string, unknown>;

  if (record.status !== "available") {
    return {
      status: "error",
      message:
        typeof record.message === "string" && record.message.trim()
          ? record.message
          : "Service de parcours indisponible.",
    };
  }

  if (
    typeof record.count !== "number" ||
    !Number.isInteger(record.count) ||
    record.count < 0 ||
    record.count > 2 ||
    !Array.isArray(record.proofs) ||
    record.proofs.length !== record.count
  ) {
    return {
      status: "error",
      message: "Incohérence détectée dans le décompte ou la cardinalité des preuves.",
    };
  }

  const seenActionIds = new Set<string>();
  const validProofs: PublicProof[] = [];

  for (const item of record.proofs) {
    if (
      !item ||
      typeof item !== "object" ||
      typeof item.actionId !== "string" ||
      !item.actionId.trim() ||
      typeof item.actionDate !== "string" ||
      !item.actionDate.trim() ||
      typeof item.locationLabel !== "string" ||
      !item.locationLabel.trim() ||
      typeof item.qualifiedAt !== "string" ||
      !item.qualifiedAt.trim()
    ) {
      return {
        status: "error",
        message: "Format d'une preuve de participation invalide.",
      };
    }

    if (seenActionIds.has(item.actionId)) {
      return {
        status: "error",
        message: "Preuves dupliquées détectées dans la réponse.",
      };
    }
    seenActionIds.add(item.actionId);

    validProofs.push({
      actionId: item.actionId,
      actionDate: item.actionDate,
      locationLabel: item.locationLabel,
      qualifiedAt: item.qualifiedAt,
    });
  }

  return {
    status: "available",
    count: record.count,
    proofs: validProofs,
  };
}

async function fetcher(url: string): Promise<BrigadeVerteApiResponse> {
  try {
    const res = await fetch(url, { cache: "no-store" });
    if (!res.ok) {
      return {
        status: "error",
        message: "Indisponibilité temporaire du service de parcours.",
      };
    }
    const json = await res.json();
    return validateBrigadeVerteApiResponse(json);
  } catch {
    return {
      status: "error",
      message: "Erreur réseau lors de la consultation du parcours.",
    };
  }
}

type Props = {
  locale?: string;
  displayMode?: string;
};

export function GamificationBrigadeVertePanel({
  locale = "fr",
  displayMode = "calme",
}: Props) {
  const identityKey = useGamificationPrivateIdentity();
  const { data: rawData, error, isLoading, mutate } = useSWR<BrigadeVerteApiResponse>(
    identityKey ? ["gamification-brigade-verte", identityKey] : null,
    () => fetcher("/api/parcours/brigade-verte"),
    {
      revalidateOnFocus: true,
      revalidateOnReconnect: true,
      dedupingInterval: 2000,
      keepPreviousData: false,
    },
  );

  const [openFaqIndex, setOpenFaqIndex] = useState<number | null>(null);

  // 1. État de chargement
  if (isLoading) {
    return (
      <section
        aria-label="Chargement du Parcours Éco-Citoyen"
        className="rounded-[1.75rem] border border-[#f0e4df] bg-white p-6 shadow-sm"
      >
        <GamificationPanelLoading
          ariaLabel="Chargement du Parcours Éco-Citoyen"
          headingWidth="w-56"
          cardHeight="h-32"
        />
      </section>
    );
  }

  // 2. Validation runtime et état d'erreur / indisponibilité (FAIL-CLOSED)
  const validated = rawData ? validateBrigadeVerteApiResponse(rawData) : undefined;

  if (error || !validated || validated.status !== "available") {
    return (
      <section
        role="region"
        aria-label="Erreur Parcours Éco-Citoyen"
        className="rounded-[1.75rem] border border-rose-200 bg-rose-50/70 p-6 shadow-sm"
      >
        <div className="flex items-start gap-3">
          <Info className="h-5 w-5 text-rose-600 mt-0.5 shrink-0" aria-hidden="true" />
          <div className="space-y-2">
            <h2 className="text-base font-bold text-rose-950">
              Parcours Éco-Citoyen | Brigade Verte Paris
            </h2>
            <p className="text-sm text-rose-800">
              Impossible de charger votre progression actuellement. Ce service est momentanément indisponible.
            </p>
            <p className="text-xs text-rose-700">
              Note : en conformité avec nos garanties d&apos;intégrité, aucune valeur n&apos;est présumée ou affichée à zéro lors d&apos;une interruption ou d&apos;une anomalie de données.
            </p>
            <div className="pt-2">
              <CmmButton
                tone="secondary"
                size="sm"
                onClick={() => { void mutate(); }}
                className="gap-2 text-rose-900 border-rose-300 hover:bg-rose-100"
              >
                <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                Réessayer la lecture
              </CmmButton>
            </div>
          </div>
        </div>
      </section>
    );
  }

  const { count, proofs } = validated;
  return (
    <GamificationBrigadeVerteAvailablePanel
      count={count}
      proofs={proofs}
      locale={locale}
      displayMode={displayMode}
      openFaqIndex={openFaqIndex}
      onToggleFaq={(index) => setOpenFaqIndex((previous) => previous === index ? null : index)}
    />
  );
}
