import type { SVGProps } from "react";

export type PublicIconName =
  | "pms"
  | "channel"
  | "booking"
  | "reservations"
  | "frontdesk"
  | "inventory"
  | "revenue"
  | "crm"
  | "housekeeping"
  | "pos"
  | "activities"
  | "accounting"
  | "multiproperty"
  | "reports"
  | "integrations"
  | "shield"
  | "hotel"
  | "resort"
  | "homestay"
  | "group";

export function PublicIcon({
  name,
  className = "pub-icon",
  ...rest
}: { name: PublicIconName; className?: string } & SVGProps<SVGSVGElement>) {
  const props: SVGProps<SVGSVGElement> = {
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 1.75,
    strokeLinecap: "round",
    strokeLinejoin: "round",
    "aria-hidden": true,
    className,
    ...rest,
  };

  switch (name) {
    case "pms":
      return (
        <svg {...props}>
          <path d="M3 21h18" />
          <path d="M5 21V7l7-4 7 4v14" />
          <path d="M9 9h.01M15 9h.01M9 13h.01M15 13h.01M10 21v-4h4v4" />
        </svg>
      );
    case "channel":
      return (
        <svg {...props}>
          <circle cx="12" cy="12" r="9" />
          <path d="M3.6 9h16.8M3.6 15h16.8" />
          <path d="M12 3a14.5 14.5 0 0 0 0 18 14.5 14.5 0 0 0 0-18" />
        </svg>
      );
    case "booking":
      return (
        <svg {...props}>
          <rect x="3" y="4" width="18" height="17" rx="2" />
          <path d="M16 2v4M8 2v4M3 10h18" />
          <path d="m9 15 2 2 4-4" />
        </svg>
      );
    case "reservations":
      return (
        <svg {...props}>
          <path d="M8 6h13M8 12h13M8 18h13" />
          <circle cx="4" cy="6" r="1" />
          <circle cx="4" cy="12" r="1" />
          <circle cx="4" cy="18" r="1" />
        </svg>
      );
    case "frontdesk":
      return (
        <svg {...props}>
          <path d="M3 18h18" />
          <path d="M5 18a7 7 0 0 1 14 0" />
          <path d="M12 7v4M10 7h4" />
        </svg>
      );
    case "inventory":
      return (
        <svg {...props}>
          <rect x="3" y="3" width="7" height="7" rx="1.5" />
          <rect x="14" y="3" width="7" height="7" rx="1.5" />
          <rect x="3" y="14" width="7" height="7" rx="1.5" />
          <rect x="14" y="14" width="7" height="7" rx="1.5" />
        </svg>
      );
    case "revenue":
      return (
        <svg {...props}>
          <path d="M3 3v18h18" />
          <path d="m7 15 4-4 3 3 6-7" />
          <path d="M17 7h3v3" />
        </svg>
      );
    case "crm":
      return (
        <svg {...props}>
          <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
          <circle cx="9" cy="7" r="4" />
          <path d="M22 21v-2a4 4 0 0 0-3-3.87" />
          <path d="M16 3.13a4 4 0 0 1 0 7.75" />
        </svg>
      );
    case "housekeeping":
      return (
        <svg {...props}>
          <path d="M12 3v4M5.6 5.6l2.8 2.8M18.4 5.6l-2.8 2.8" />
          <path d="M4 13h16l-1.5 7.5a1 1 0 0 1-1 .5h-11a1 1 0 0 1-1-.5L4 13Z" />
        </svg>
      );
    case "pos":
      return (
        <svg {...props}>
          <path d="M3 2v7c0 1.1.9 2 2 2h4a2 2 0 0 0 2-2V2" />
          <path d="M7 2v20" />
          <path d="M21 15V2a5 5 0 0 0-5 5v6c0 1.1.9 2 2 2h3Zm0 0v7" />
        </svg>
      );
    case "activities":
      return (
        <svg {...props}>
          <circle cx="12" cy="12" r="9" />
          <path d="m16.2 7.8-2.1 6.3-6.3 2.1 2.1-6.3 6.3-2.1Z" />
        </svg>
      );
    case "accounting":
      return (
        <svg {...props}>
          <path d="M4 2v20l2-1 2 1 2-1 2 1 2-1 2 1 2-1 2 1V2l-2 1-2-1-2 1-2-1-2 1-2-1-2 1Z" />
          <path d="M8 7h8M8 11h8M8 15h5" />
        </svg>
      );
    case "multiproperty":
      return (
        <svg {...props}>
          <path d="M2 21h20" />
          <path d="M4 21V9l5-3 5 3v12" />
          <path d="M14 21V5l6 3v13" />
          <path d="M8 12h2M8 16h2M17 11h1M17 15h1" />
        </svg>
      );
    case "reports":
      return (
        <svg {...props}>
          <path d="M3 3v18h18" />
          <path d="M7 17v-5M12 17V9M17 17v-8" />
        </svg>
      );
    case "integrations":
      return (
        <svg {...props}>
          <path d="M9 17H7A5 5 0 0 1 7 7h2" />
          <path d="M15 7h2a5 5 0 1 1 0 10h-2" />
          <path d="M8 12h8" />
        </svg>
      );
    case "shield":
      return (
        <svg {...props}>
          <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10Z" />
          <path d="m9 12 2 2 4-4" />
        </svg>
      );
    case "hotel":
      return (
        <svg {...props}>
          <path d="M4 21V5a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v16" />
          <path d="M2 21h20M9 7h1M14 7h1M9 11h1M14 11h1M10 21v-5h4v5" />
        </svg>
      );
    case "resort":
      return (
        <svg {...props}>
          <path d="M13 8c0-2.76-2.46-5-5.5-5S2 5.24 2 8h2l1-1 1 1h4" />
          <path d="M13 7.14A5.82 5.82 0 0 1 16.5 6c3.04 0 5.5 2.24 5.5 5h-3l-1-1-1 1h-3" />
          <path d="M5.89 9.71c-2.15 2.15-2.3 5.47-.35 7.43l4.24-4.25.7-.7.71-.71 2.12-2.12c-1.95-1.96-5.27-1.8-7.42.35Z" />
          <path d="M11 15.5c.5 2.5-.17 4.5-1 6.5h4c2-5.5-.5-12-1-14" />
        </svg>
      );
    case "homestay":
      return (
        <svg {...props}>
          <path d="m3 10 9-7 9 7" />
          <path d="M5 9v11a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V9" />
          <path d="M10 21v-6h4v6" />
        </svg>
      );
    case "group":
      return (
        <svg {...props}>
          <rect x="2" y="7" width="8" height="14" rx="1" />
          <rect x="14" y="3" width="8" height="18" rx="1" />
          <path d="M6 11h.01M6 15h.01M18 7h.01M18 11h.01M18 15h.01" />
        </svg>
      );
  }
}
