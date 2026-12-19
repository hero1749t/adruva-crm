import { useState } from "react";
import { Building2, Globe, MapPin, Phone } from "lucide-react";
import { extractDomainFromUrl, resolveCompanyFaviconUrl } from "@/lib/contact-validation";
import { cn } from "@/lib/utils";

export function CompanyLogoAvatar({
  companyName,
  leadName,
  websiteUrl,
  logoUrl,
  size = "md",
}: {
  companyName?: string | null;
  leadName?: string | null;
  websiteUrl?: string | null;
  logoUrl?: string | null;
  size?: "sm" | "md" | "lg";
}) {
  const [imgError, setImgError] = useState(false);
  const resolvedUrl = logoUrl?.trim() || resolveCompanyFaviconUrl(websiteUrl);
  const displayTitle = companyName?.trim() || leadName?.trim() || "Company";
  const initial = displayTitle.charAt(0).toUpperCase() || "C";
  const domain = extractDomainFromUrl(websiteUrl);

  const dims =
    size === "lg"
      ? "h-11 w-11 rounded-xl text-base"
      : size === "sm"
        ? "h-7 w-7 rounded-lg text-xs"
        : "h-9 w-9 rounded-xl text-sm";

  if (resolvedUrl && !imgError) {
    return (
      <div
        title={domain ? `${displayTitle} (${domain})` : displayTitle}
        className={cn(
          "relative flex shrink-0 items-center justify-center overflow-hidden border border-border/80 bg-white p-1.5 shadow-sm",
          dims
        )}
      >
        <img
          src={resolvedUrl}
          alt={displayTitle}
          className="h-full w-full object-contain"
          onError={() => setImgError(true)}
        />
      </div>
    );
  }

  return (
    <div
      title={displayTitle}
      className={cn(
        "flex shrink-0 items-center justify-center border border-primary/25 bg-primary/10 font-display font-bold text-primary shadow-sm",
        dims
      )}
    >
      {companyName?.trim() ? initial : <Building2 className="h-4 w-4" />}
    </div>
  );
}

function GlassMarbleOrb({
  background,
  glowColor,
  ringClass = "ring-white/25",
  className,
  children,
}: {
  background: string;
  glowColor: string;
  ringClass?: string;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <span
      className={cn(
        "relative inline-flex h-10 w-10 items-center justify-center overflow-hidden rounded-full ring-1 transition-all duration-200 group-hover:scale-105",
        ringClass,
        className
      )}
      style={{
        background,
        boxShadow: `0 6px 14px -3px ${glowColor}, inset 0 -4px 8px rgba(0,0,0,0.32), inset 0 2px 4px rgba(255,255,255,0.55)`,
      }}
    >
      {/* Curved upper glass sheen */}
      <span
        aria-hidden="true"
        className="pointer-events-none absolute left-[12%] right-[12%] top-[5%] h-[42%] rounded-full"
        style={{
          background:
            "linear-gradient(180deg, rgba(255,255,255,0.72) 0%, rgba(255,255,255,0.18) 65%, rgba(255,255,255,0) 100%)",
        }}
      />
      {/* Crisp specular pinpoint */}
      <span
        aria-hidden="true"
        className="pointer-events-none absolute left-[22%] top-[16%] h-1.5 w-2.5 -rotate-25 rounded-full bg-white/80 blur-[0.4px]"
      />
      {/* Subtle bottom caustic reflection */}
      <span
        aria-hidden="true"
        className="pointer-events-none absolute bottom-[6%] left-[25%] right-[25%] h-[18%] rounded-full"
        style={{
          background:
            "radial-gradient(ellipse at center, rgba(255,255,255,0.38) 0%, rgba(255,255,255,0) 75%)",
        }}
      />
      <span className="relative z-10 flex items-center justify-center drop-shadow-[0_1px_2px_rgba(0,0,0,0.35)]">
        {children}
      </span>
    </span>
  );
}

/** 3D glossy glass marble ("kancha") brand icons for crisp visibility in light & dark mode. */
export function GmailSquircleIcon({ className }: { className?: string }) {
  return (
    <GlassMarbleOrb
      background="radial-gradient(circle at 32% 26%, #ffffff 0%, #f1f5f9 55%, #cbd5e1 100%)"
      glowColor="rgba(234,67,53,0.28)"
      ringClass="ring-slate-300/80 dark:ring-white/35"
      className={className}
    >
      <svg viewBox="0 0 24 24" className="h-[19px] w-[19px]" aria-hidden="true">
        <path fill="#EA4335" d="M20 18h-2V9.25L12 13.75 6 9.25V18H4V6h1.2l6.8 5.1L18.8 6H20z" />
        <path fill="#4285F4" d="M4 6h2v12H4a1.5 1.5 0 0 1-1.5-1.5v-9A1.5 1.5 0 0 1 4 6z" />
        <path fill="#34A853" d="M18 6h2a1.5 1.5 0 0 1 1.5 1.5v9A1.5 1.5 0 0 1 20 18h-2V6z" />
        <path fill="#FBBC05" d="M18 6l-6 4.5V13.75L18 9.25z" />
        <path fill="#C5221F" d="M6 6l6 4.5V13.75L6 9.25z" />
      </svg>
    </GlassMarbleOrb>
  );
}

export function LinkedInSquircleIcon({ className }: { className?: string }) {
  return (
    <GlassMarbleOrb
      background="radial-gradient(circle at 30% 24%, #60A5FA 0%, #0A66C2 55%, #063970 100%)"
      glowColor="rgba(10,102,194,0.45)"
      className={cn("text-white", className)}
    >
      <svg viewBox="0 0 24 24" className="h-[19px] w-[19px] fill-current" aria-hidden="true">
        <path d="M6.94 8.5H3.56V19.5H6.94V8.5ZM5.25 3.5C4.14 3.5 3.25 4.39 3.25 5.5C3.25 6.6 4.14 7.5 5.25 7.5C6.35 7.5 7.25 6.6 7.25 5.5C7.25 4.39 6.35 3.5 5.25 3.5ZM20.44 13.02C20.44 9.88 18.76 8.22 16.22 8.22C14.37 8.22 13.45 9.24 12.97 10V8.5H9.61C9.66 9.45 9.61 19.5 9.61 19.5H12.97V13.36C12.97 13.03 13 12.7 13.1 12.46C13.36 11.8 13.97 11.12 14.98 11.12C16.31 11.12 17.06 12.13 17.06 13.61V19.5H20.44V13.02Z" />
      </svg>
    </GlassMarbleOrb>
  );
}

export function InstagramSquircleIcon({ className }: { className?: string }) {
  return (
    <GlassMarbleOrb
      background="radial-gradient(circle at 28% 105%, #fdf497 0%, #fd5949 36%, #d6249f 68%, #285AEB 100%)"
      glowColor="rgba(214,36,159,0.45)"
      className={cn("text-white", className)}
    >
      <svg viewBox="0 0 24 24" className="h-[19px] w-[19px]" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <rect x="3" y="3" width="18" height="18" rx="5" ry="5" />
        <circle cx="12" cy="12" r="4" />
        <circle cx="17.5" cy="6.5" r="1" fill="currentColor" stroke="none" />
      </svg>
    </GlassMarbleOrb>
  );
}

export function FacebookSquircleIcon({ className }: { className?: string }) {
  return (
    <GlassMarbleOrb
      background="radial-gradient(circle at 30% 24%, #6CB2FF 0%, #1877F2 56%, #0B3F8A 100%)"
      glowColor="rgba(24,119,242,0.45)"
      className={cn("text-white", className)}
    >
      <svg viewBox="0 0 24 24" className="h-[19px] w-[19px] fill-current" aria-hidden="true">
        <path d="M13.6 21v-8.2h2.75l.41-3.2H13.6V7.55c0-.93.26-1.56 1.59-1.56h1.7V3.13c-.3-.04-1.31-.13-2.49-.13-2.47 0-4.16 1.5-4.16 4.27V9.6H7.45v3.2h2.79V21h3.36z" />
      </svg>
    </GlassMarbleOrb>
  );
}

export function WhatsAppSquircleIcon({ className }: { className?: string }) {
  return (
    <GlassMarbleOrb
      background="radial-gradient(circle at 30% 24%, #6EE7A0 0%, #25D366 52%, #0F7A3B 100%)"
      glowColor="rgba(37,211,102,0.45)"
      className={cn("text-white", className)}
    >
      <svg viewBox="0 0 24 24" className="h-[19px] w-[19px] fill-current" aria-hidden="true">
        <path d="M12.04 2C6.51 2 2 6.46 2 11.96c0 1.94.56 3.79 1.55 5.38L2.02 22l4.84-1.49a10.05 10.05 0 0 0 5.18 1.43c5.53 0 10.04-4.46 10.04-9.98C22.08 6.46 17.57 2 12.04 2zm5.77 14.17c-.24.67-1.4 1.29-1.94 1.37-.5.07-1.14.1-1.84-.12-.43-.14-.98-.32-1.69-.63-2.98-1.28-4.92-4.29-5.07-4.49-.15-.2-1.21-1.6-1.21-3.05 0-1.45.76-2.16 1.03-2.46.27-.3.59-.37.78-.37h.56c.18 0 .42-.07.66.5.24.58.83 2.02.9 2.16.07.15.12.32.02.52-.1.2-.15.32-.29.49-.15.17-.31.38-.44.51-.15.15-.3.31-.13.61.17.3.76 1.25 1.63 2.02 1.12.99 2.07 1.3 2.37 1.45.3.15.47.12.64-.07.17-.2.74-.86.94-1.15.2-.3.39-.25.66-.15.27.1 1.72.81 2.01.96.3.15.49.22.56.34.07.12.07.7-.17 1.37z" />
      </svg>
    </GlassMarbleOrb>
  );
}

export function CallSquircleIcon({ className }: { className?: string }) {
  return (
    <GlassMarbleOrb
      background="radial-gradient(circle at 30% 24%, #5EEAD4 0%, #10B981 52%, #065F46 100%)"
      glowColor="rgba(16,185,129,0.42)"
      className={cn("text-white", className)}
    >
      <Phone className="h-[18px] w-[18px]" />
    </GlassMarbleOrb>
  );
}

export function WebsiteSquircleIcon({ className }: { className?: string }) {
  return (
    <GlassMarbleOrb
      background="radial-gradient(circle at 30% 24%, #94A3B8 0%, #334155 54%, #0F172A 100%)"
      glowColor="rgba(51,65,85,0.42)"
      className={cn("text-white", className)}
    >
      <Globe className="h-[19px] w-[19px]" />
    </GlassMarbleOrb>
  );
}

export function DirectorySquircleIcon({ className }: { className?: string }) {
  return (
    <GlassMarbleOrb
      background="radial-gradient(circle at 30% 24%, #FDE047 0%, #F59E0B 52%, #B45309 100%)"
      glowColor="rgba(245,158,11,0.42)"
      className={cn("text-white", className)}
    >
      <MapPin className="h-[19px] w-[19px]" />
    </GlassMarbleOrb>
  );
}
