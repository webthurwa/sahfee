/**
 * @sahfee/widget — <sahfee-badge> Web Component (MIT License)
 *
 * Drop-in marketplace badge with Shadow DOM style isolation and zero dependencies.
 *
 * Usage:
 *   <script src="https://your-sahfee-server.example.com/embed.js" defer></script>
 *   <sahfee-badge proof-id="shf_abc12345"></sahfee-badge>
 *
 * Or load the script from GitHub Pages and point api-base at your self-hosted server:
 *   <script src="https://webthurwa.github.io/sahfee/embed.js" defer></script>
 *   <sahfee-badge proof-id="shf_abc12345" api-base="https://your-sahfee-server.example.com"></sahfee-badge>
 *
 * Optional attributes:
 *   api-base="https://your-self-hosted-sahfee.example.com"
 *   theme="dark" | "light"
 */
(function () {
  if (typeof window === "undefined" || !("customElements" in window)) return;
  if (customElements.get("sahfee-badge")) return;

  const defaultApiBase = (function () {
    try {
      if (document.currentScript && document.currentScript.src) {
        return new URL(document.currentScript.src, window.location.href).origin;
      }
    } catch {
      // Ignore malformed script URL and fall back to page origin
    }
    return window.location.origin;
  })();

  function formatAge(iso) {
    const mins = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 60000));
    if (mins < 1) return "just now";
    if (mins < 60) return `${mins}m ago`;
    const hrs = Math.floor(mins / 60);
    if (hrs < 24) return `${hrs}h ago`;
    return `${Math.floor(hrs / 24)}d ago`;
  }

  class SahfeeBadge extends HTMLElement {
    static get observedAttributes() {
      return ["proof-id", "api-base", "theme"];
    }

    constructor() {
      super();
      this.attachShadow({ mode: "open" });
    }

    connectedCallback() {
      this.load();
    }

    attributeChangedCallback() {
      if (this.isConnected) this.load();
    }

    get apiBase() {
      return (this.getAttribute("api-base") || defaultApiBase).replace(/\/$/, "");
    }

    get theme() {
      return this.getAttribute("theme") === "light" ? "light" : "dark";
    }

    render(state) {
      const isLight = this.theme === "light";
      const bg =
        state.tone === "danger"
          ? isLight
            ? "#fef2f2"
            : "rgba(239, 68, 68, 0.16)"
          : state.tone === "success"
          ? isLight
            ? "#ecfdf5"
            : "rgba(16, 185, 129, 0.14)"
          : isLight
          ? "#f4f4f5"
          : "rgba(255, 255, 255, 0.08)";

      const border =
        state.tone === "danger"
          ? "rgba(239, 68, 68, 0.45)"
          : state.tone === "success"
          ? "rgba(16, 185, 129, 0.4)"
          : isLight
          ? "#d4d4d8"
          : "rgba(255, 255, 255, 0.15)";

      const text =
        state.tone === "danger"
          ? isLight
            ? "#991b1b"
            : "#fecaca"
          : state.tone === "success"
          ? isLight
            ? "#065f46"
            : "#a7f3d0"
          : isLight
          ? "#3f3f46"
          : "#d4d4d8";

      const dot =
        state.tone === "danger"
          ? "#ef4444"
          : state.tone === "success"
          ? "#10b981"
          : "#a1a1aa";

      const href = state.href || `${this.apiBase}/verify`;

      this.shadowRoot.innerHTML = `
        <style>
          :host { display: inline-block; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; }
          a {
            display: inline-flex;
            align-items: center;
            gap: 8px;
            min-height: 36px;
            padding: 6px 12px;
            border-radius: 9999px;
            border: 1px solid ${border};
            background: ${bg};
            color: ${text};
            font-size: 12px;
            font-weight: 700;
            text-decoration: none;
            line-height: 1.2;
            transition: opacity 150ms ease;
          }
          a:hover { opacity: 0.9; }
          a:focus-visible { outline: 2px solid #10b981; outline-offset: 2px; }
          .dot { width: 8px; height: 8px; border-radius: 9999px; background: ${dot}; flex-shrink: 0; }
          .meta { font-weight: 500; opacity: 0.85; }
        </style>
        <a href="${href}" target="_blank" rel="noopener noreferrer">
          <span class="dot" aria-hidden="true"></span>
          <span>${state.label}</span>
          ${state.meta ? `<span class="meta">&bull; ${state.meta}</span>` : ""}
        </a>
      `;
    }

    async load() {
      const proofId = this.getAttribute("proof-id");
      if (!proofId) {
        this.render({ tone: "neutral", label: "Missing Sahfee proof-id" });
        return;
      }

      this.render({ tone: "neutral", label: "Checking Sahfee proof..." });

      try {
        const res = await fetch(`${this.apiBase}/api/v1/proofs/${encodeURIComponent(proofId)}`);
        if (!res.ok) {
          this.render({
            tone: "neutral",
            label: "Unverified Photo",
            href: `${this.apiBase}/verify`,
          });
          return;
        }
        const { proof } = await res.json();
        const proofUrl = `${this.apiBase}/p/${encodeURIComponent(proof.proofId)}`;

        if (proof.status === "reported_stolen") {
          this.render({
            tone: "danger",
            label: "Reported Stolen",
            meta: "Do not buy",
            href: proofUrl,
          });
          return;
        }

        if (proof.status === "disputed" || proof.status === "revoked_by_challenge") {
          this.render({
            tone: "danger",
            label: proof.status === "revoked_by_challenge" ? "Proof Revoked" : "Ownership Disputed",
            meta: "Do not send deposit",
            href: proofUrl,
          });
          return;
        }

        if (proof.status === "in_transit") {
          this.render({
            tone: "neutral",
            label: "In Transit",
            meta: "Not for sale",
            href: proofUrl,
          });
          return;
        }

        this.render({
          tone: "success",
          label: proof.authorizedAgentLabel
            ? `Authorized Agent (${proof.authorizedAgentLabel})`
            : proof.proofTier === "live_anchored"
            ? "Verified Possession"
            : "Verified Live Photo",
          meta: formatAge(proof.capturedAt),
          href: proofUrl,
        });
      } catch {
        this.render({
          tone: "neutral",
          label: "Verify on Sahfee",
          href: `${this.apiBase}/p/${encodeURIComponent(proofId)}`,
        });
      }
    }
  }

  customElements.define("sahfee-badge", SahfeeBadge);
})();
