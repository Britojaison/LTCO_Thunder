import { THUNDER_FIELDS, THUNDER_FIELD_MAP, type ThunderFieldKey } from "./fields";

type ThunderField = (typeof THUNDER_FIELDS)[number];

export const CAMPAIGN_DESTINATION_FIELDS = [
  {
    key: "__deal_payout__",
    label: "Cost to Influencer (payout)",
    description: "Campaign-specific amount paid to the influencer for this campaign",
    scope: "campaign" as const,
    dataType: "currency" as const,
    acceptedFormats: "Numeric currency amount (e.g. 15000, ₹15,000); never permanent reel pricing",
    group: "Campaign & Deal Information",
  },
  {
    key: "__deal_client_price__",
    label: "Client Price (client_price)",
    description: "Amount billed/charged to the brand/client for this campaign deal",
    scope: "campaign" as const,
    dataType: "currency" as const,
    acceptedFormats: "Numeric currency amount (e.g. 25000, ₹25,000)",
    group: "Campaign & Deal Information",
  },
  {
    key: "__deal_profit__",
    label: "Campaign Profit (calculation input)",
    description: "Campaign deal profit (Cost to Client minus Cost to Influencer)",
    scope: "campaign" as const,
    dataType: "currency" as const,
    acceptedFormats: "Numeric currency amount, positive or negative (e.g. 10000, -500)",
    group: "Campaign & Deal Information",
  },
  {
    key: "__deal_payment_status__",
    label: "Payment Status (payment_status)",
    description: "Campaign payout status for the influencer deal",
    scope: "campaign" as const,
    dataType: "enum" as const,
    acceptedFormats: "Paid | Partly Paid | Pending",
    group: "Campaign & Deal Information",
  },
  {
    key: "__deal_invoice_url__",
    label: "Campaign Invoice URL (invoice_path)",
    description: "Invoice link or reference URL for the campaign deal",
    scope: "campaign" as const,
    dataType: "url" as const,
    acceptedFormats: "Valid http:// or https:// URL",
    group: "Campaign & Deal Information",
  },
  {
    key: "__deal_poc__",
    label: "Campaign Point of Contact (POC)",
    description: "Internal agency POC / owner for this campaign deal",
    scope: "campaign" as const,
    dataType: "text" as const,
    acceptedFormats: "Team member name or email",
    group: "Campaign & Deal Information",
  },
  {
    key: "__deal_email_status__",
    label: "Email Status",
    description: "Whether the campaign email has been sent to the influencer",
    scope: "campaign" as const,
    dataType: "enum" as const,
    acceptedFormats: "Sent | Not Sent | Unknown",
    group: "Campaign & Deal Information",
  },
] as const;

export type CampaignFinancialTarget = (typeof CAMPAIGN_DESTINATION_FIELDS)[number]["key"];
export type UnifiedDestinationKey = ThunderFieldKey | CampaignFinancialTarget;

export type DestinationScope = "influencer" | "campaign";
export type DestinationRequiredness = "required" | "optional" | "conditional";
export type DestinationDataType =
  | "text"
  | "number"
  | "currency"
  | "percentage"
  | "url"
  | "email"
  | "phone"
  | "enum"
  | "boolean"
  | "list";

export interface UnifiedDestinationField {
  key: UnifiedDestinationKey;
  label: string;
  description: string;
  scope: DestinationScope;
  requiredness: DestinationRequiredness;
  dataType: DestinationDataType;
  acceptedFormats: string;
  normalizationRule: string;
  validationRule: string;
  crossColumnDependencies: string;
  group: string;
}

function inferThunderFieldMeta(field: ThunderField): {
  requiredness: DestinationRequiredness;
  dataType: DestinationDataType;
  acceptedFormats: string;
  normalizationRule: string;
  validationRule: string;
  crossColumnDependencies: string;
} {
  if (field.key === "name") {
    return {
      requiredness: "conditional",
      dataType: "text",
      acceptedFormats: "Creator or channel display name",
      normalizationRule: "Trim whitespace, Unicode NFC; derive from handle if blank",
      validationRule: "Reject placeholders and URLs; warn on numeric-only names",
      crossColumnDependencies: "Required if handle and social URLs are absent",
    };
  }
  if (field.key === "creator_name") {
    return {
      requiredness: "optional",
      dataType: "text",
      acceptedFormats: "Optional creator display name",
      normalizationRule: "Trim whitespace; accept null, empty, and missing values without warnings",
      validationRule: "Optional text; when non-empty reject URLs and warn on numeric-only values",
      crossColumnDependencies: "Independent of Influencer Name (name); both may be mapped together",
    };
  }
  if (field.key === "handle" || field.key === "instagram_profile_url") {
    return {
      requiredness: "conditional",
      dataType: field.key === "instagram_profile_url" ? "url" : "text",
      acceptedFormats:
        field.key === "instagram_profile_url"
          ? "https://instagram.com/<username>"
          : "@username or https://instagram.com/<username>",
      normalizationRule: "Lowercase, strip @ and query params",
      validationRule:
        field.key === "instagram_profile_url"
          ? "Require valid instagram.com profile URL; reject unrelated domains and reel URLs"
          : "Valid Instagram handle [a-z0-9._]{1,30}",
      crossColumnDependencies: "Required for Instagram influencer imports unless YouTube-only",
    };
  }
  if (field.key === "sample_posts") {
    return {
      requiredness: "conditional",
      dataType: "url",
      acceptedFormats: "Instagram Reel/Post URL or shortcode",
      normalizationRule: "Canonicalize media URL and deduplicate",
      validationRule: "Valid content URL; reject profile URLs and malformed links",
      crossColumnDependencies: "Required when importing reels",
    };
  }
  if (field.key === "email") {
    return {
      requiredness: "optional",
      dataType: "email",
      acceptedFormats: "Valid email address (name@domain.com)",
      normalizationRule: "Trim whitespace and lowercase domain",
      validationRule: "Strict RFC email format check",
      crossColumnDependencies: "None",
    };
  }
  if (field.key === "phone" || field.key === "whatsapp") {
    return {
      requiredness: "optional",
      dataType: "phone",
      acceptedFormats: "Phone number with 7–15 digits",
      normalizationRule: "Format to E.164 using default country code",
      validationRule: "Reject scientific notation and invalid phone numbers",
      crossColumnDependencies: "None",
    };
  }
  if (field.key === "manager_contact") {
    return {
      requiredness: "optional",
      dataType: "text",
      acceptedFormats: "Valid email address or 7–15 digit phone number",
      normalizationRule: "Normalize as email or E.164 phone",
      validationRule: "Must pass either email or phone validation when non-empty",
      crossColumnDependencies: "None",
    };
  }
  if (field.key.includes("_url")) {
    return {
      requiredness: "optional",
      dataType: "url",
      acceptedFormats: "Valid http(s) social profile URL",
      normalizationRule: "Canonicalize platform URL",
      validationRule: "Must match expected platform host/format",
      crossColumnDependencies: "None",
    };
  }
  if (field.key === "engagement_rate") {
    return {
      requiredness: "optional",
      dataType: "percentage",
      acceptedFormats: "Percentage number (0–100, e.g. 4.2 or 4.2%)",
      normalizationRule: "Strip % and round to 3 decimals",
      validationRule: "Finite number between 0 and 100 inclusive",
      crossColumnDependencies: "None",
    };
  }
  if (field.group === "Pricing") {
    if (field.key === "open_to_barter" || field.key === "gst_registered") {
      return {
        requiredness: "optional",
        dataType: "boolean",
        acceptedFormats: "Yes | No | True | False | 1 | 0",
        normalizationRule: "Normalize to boolean; preserve false",
        validationRule: "Warn on unsupported non-empty boolean strings",
        crossColumnDependencies: "None",
      };
    }
    return {
      requiredness: "optional",
      dataType: "currency",
      acceptedFormats: "Numeric rate card amount (permanent profile rate)",
      normalizationRule: "Parse currency symbol and K/M/B/L/Cr suffixes; 0 is valid",
      validationRule: "Finite non-negative number; never convert between currencies",
      crossColumnDependencies: "Distinct from campaign deal payout",
    };
  }
  if (field.isNumeric) {
    return {
      requiredness: "optional",
      dataType: "number",
      acceptedFormats: "Non-negative numeric count (supports K/M/B/L/Cr, 0 is valid)",
      normalizationRule: "Parse suffix multipliers into finite non-negative integer",
      validationRule: "Reject negative numbers and non-numeric text",
      crossColumnDependencies: "None",
    };
  }
  if (field.isArray) {
    return {
      requiredness: "optional",
      dataType: "list",
      acceptedFormats: "Comma-separated text values",
      normalizationRule: "Split on commas/semicolons, trim, deduplicate",
      validationRule: "Normalize recognized format/category aliases",
      crossColumnDependencies: "None",
    };
  }
  return {
    requiredness: "optional",
    dataType: "text",
    acceptedFormats: "Plain text",
    normalizationRule: "Trim whitespace",
    validationRule: "Reject invalid URLs/emails/numbers on location and name fields",
    crossColumnDependencies: "None",
  };
}

export const UNIFIED_DESTINATION_FIELDS: readonly UnifiedDestinationField[] = [
  ...THUNDER_FIELDS.map((field) => {
    const meta = inferThunderFieldMeta(field);
    return {
      key: field.key,
      label: field.label,
      description: field.description,
      scope: "influencer" as const,
      requiredness: meta.requiredness,
      dataType: meta.dataType,
      acceptedFormats: meta.acceptedFormats,
      normalizationRule: meta.normalizationRule,
      validationRule: meta.validationRule,
      crossColumnDependencies: meta.crossColumnDependencies,
      group: field.group,
    };
  }),
  ...CAMPAIGN_DESTINATION_FIELDS.map((field) => ({
    key: field.key,
    label: field.label,
    description: field.description,
    scope: field.scope,
    requiredness: "optional" as const,
    dataType: field.dataType,
    acceptedFormats: field.acceptedFormats,
    normalizationRule: "Deterministic campaign-level normalization",
    validationRule:
      field.key === "__deal_invoice_url__"
        ? "Optional; validate http(s) URL only when non-empty"
        : field.key === "__deal_profit__"
          ? "Allow negative profit as loss; flag 3-value mismatch for review"
          : "Strict campaign deal validation",
    crossColumnDependencies:
      field.key === "__deal_payout__" || field.key === "__deal_client_price__" || field.key === "__deal_profit__"
        ? "Smart derivation across Cost to Client, Cost to Influencer, and Profit"
        : "None",
    group: field.group,
  })),
];

export const UNIFIED_DESTINATION_MAP = new Map<string, UnifiedDestinationField>(
  UNIFIED_DESTINATION_FIELDS.map((f) => [f.key, f]),
);

const CAMPAIGN_TARGET_SET = new Set<string>(CAMPAIGN_DESTINATION_FIELDS.map((t) => t.key));

export function isCampaignDestinationKey(target: string | null | undefined): target is CampaignFinancialTarget {
  return Boolean(target && CAMPAIGN_TARGET_SET.has(target));
}

export function isValidDestinationKey(target: string | null | undefined): target is UnifiedDestinationKey {
  if (!target) return false;
  return THUNDER_FIELD_MAP.has(target as ThunderFieldKey) || CAMPAIGN_TARGET_SET.has(target);
}

export function buildUnifiedFieldCatalogPrompt(): string {
  return UNIFIED_DESTINATION_FIELDS.map(
    (f) =>
      `[${f.scope}] ${f.key} (${f.label}) | type=${f.dataType} | formats=${f.acceptedFormats} | ${f.description}`,
  ).join("\n");
}
