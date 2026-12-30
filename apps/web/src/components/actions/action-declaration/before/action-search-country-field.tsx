"use client";

import { CmmField, CmmSelect } from "@/components/ui/cmm-field";
import {
  DEFAULT_COUNTRY_CODE,
  ISO_3166_ALPHA_2_CODES,
  parseCountryCode,
  type CountryCode,
} from "@/lib/user-location-preference";
import { ACTION_COUNTRY_LABELS_FR } from "./country-labels.fr";

function countryLabel(countryCode: CountryCode): string {
  return ACTION_COUNTRY_LABELS_FR[countryCode] ?? countryCode;
}

export function ActionSearchCountryField({
  countryCode = DEFAULT_COUNTRY_CODE,
  onChange,
}: {
  countryCode?: CountryCode;
  onChange: (countryCode: CountryCode) => void;
}) {
  return (
    <div className="w-full min-w-32">
      <CmmField
        id="action-search-country"
        label="Pays du lieu de l’action"
      >
        <CmmSelect
          value={countryCode}
          onChange={(event) => {
            const nextCountry = parseCountryCode(event.target.value);
            if (nextCountry) onChange(nextCountry);
          }}
        >
          {ISO_3166_ALPHA_2_CODES.map((code) => (
            <option key={code} value={code}>
              {countryLabel(code)} ({code})
            </option>
          ))}
        </CmmSelect>
      </CmmField>
    </div>
  );
}
