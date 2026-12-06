/**
 * Early-access / research-preview trust copy + consent (local).
 * SoT: docs/02-product/solenos-trust-consent-flow.md · learning-first release
 * Visible, accessible — never a legal wall before care value.
 */

export const SUPPORT_EMAIL = "davidsolenos@gmail.com";

export const EARLY_ACCESS_BADGE = "Early Access";

export const RESEARCH_PREVIEW_CONSENT_KEY = "solenos_research_preview_ack_v1";

export const RESEARCH_PREVIEW_SECTION = {
  title: "SolenOS Early Version",
  lead:
    "You are using an early version of SolenOS. We are working to make it more useful for family caregivers.",
  complexity:
    "Every person's care is different. To understand what is happening, SolenOS needs the details shared over time and the judgment of the people involved.",
  mayNotice: [
    "features that are not ready yet",
    "wording that may be unclear",
    "times when SolenOS may miss part of the story",
    "suggestions that need checking or more information",
    "parts of the app that are still changing",
  ],
  feedback:
    "Your feedback helps us improve how SolenOS brings care notes together, notices changes, and shows what may need attention.",
  ackLabel: "I understand this is an early version.",
} as const;

export const FREE_EARLY_ACCESS_SECTION = {
  title: "Free Early Access",
  body: [
    "You are currently using SolenOS during our early access period at no cost.",
    "This allows caregivers to explore SolenOS and help us improve how it understands real caregiving situations.",
    "As SolenOS develops, access and pricing may change in the future.",
    "Early users help shape what SolenOS becomes.",
  ],
} as const;

export const WHY_SOLENOS_EXISTS_SHORT = {
  title: "Why SolenOS Exists",
  body: [
    "Caregiving often involves scattered information, changing situations, and difficult decisions.",
    "Important details can get lost between conversations, documents, appointments, and everyday responsibilities.",
    "SolenOS is being built to help caregivers bring care information together over time — what happened, what changed, what is known, and what still needs attention.",
  ],
} as const;

export const WHAT_SOLENOS_DOES = {
  title: "What SolenOS does",
  items: [
    "bring care information together",
    "bring notes, documents, and updates together",
    "point out important events",
    "show how things change over time",
    "show what we know",
    "show what is still missing",
  ],
} as const;

export const WHAT_SOLENOS_DOES_NOT = {
  title: "What SolenOS does not do",
  items: [
    "diagnose health conditions",
    "replace healthcare professionals",
    "make medical decisions",
    "provide emergency guidance",
    "guarantee every suggestion is right",
  ],
  closing:
    "SolenOS helps organize care information. It does not replace medical care.",
} as const;

export const YOUR_INFORMATION_SECTION = {
  title: "Your Information",
  body: [
    "SolenOS uses the details you share to keep care information organized.",
    "The details you share are saved in your Care Record.",
    "We encourage you to only upload information you are comfortable storing in SolenOS.",
    "You remain responsible for reviewing information and deciding what actions to take.",
  ],
} as const;

export const HOW_TO_USE_SECTION = {
  title: "How To Use SolenOS",
  lead: "You do not need to write perfectly. You can share a simple observation, a question, a document, a message, or a care update.",
  examples: [
    "Mom has been sleeping more this week.",
    "Dad came home from hospital yesterday.",
    "The doctor changed this medication.",
    "I am worried something has changed.",
  ],
  closing: "SolenOS works best when information is added over time.",
} as const;

export const QUESTIONS_EXPECTATION_SECTION = {
  title: "Understanding Takes Context",
  body: [
    "Care situations change over time.",
    "SolenOS may ask a question when an important detail is missing.",
    "Your answers can help explain what changed, when it happened, and what still needs checking.",
  ],
} as const;

export const MEDICAL_DISCLAIMER_SHORT =
  "SolenOS helps keep care information organized. It does not replace medical advice, healthcare professionals, or emergency help.";

export const EMERGENCY_BOUNDARY =
  "If someone may be in immediate danger or needs urgent medical help, contact local emergency services or a healthcare professional.";

export const UPLOAD_PRIVACY_NOTICE =
  "Your uploads may contain sensitive care information. Please only upload information you are comfortable storing in SolenOS.";

export const IN_APP_IMPROVING_NOTICE =
  "We are improving how SolenOS brings care information together and notices changes. If something seems wrong or an important detail is missing, please tell us.";

export const EARLY_USER_STATUS = {
  title: "Early Access User",
  body: "You are among the first caregivers helping shape SolenOS. Your feedback helps us learn what is useful, what is confusing, and what needs to work better.",
} as const;

export const CONTINUING_AGREEMENT =
  "By continuing to use SolenOS, you agree to our Terms of Service and Privacy Policy.";

export const FEEDBACK_INVITE =
  "Your feedback helps us improve SolenOS. If something is unclear, wrong, or missing, please tell us.";

export const UNDERSTANDING_FEEDBACK_QUESTION =
  "Was this explanation clear and correct?";

export const UNDERSTANDING_MISUNDERSTAND_OPTIONS = [
  "Missing important information",
  "This is not what happened",
  "This seems more or less important than it should",
  "The explanation was hard to understand",
  "Other",
] as const;

export function hasResearchPreviewAck(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return window.localStorage.getItem(RESEARCH_PREVIEW_CONSENT_KEY) === "1";
  } catch {
    return false;
  }
}

export function markResearchPreviewAck(): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(
      RESEARCH_PREVIEW_CONSENT_KEY,
      "1",
    );
    window.localStorage.setItem(
      `${RESEARCH_PREVIEW_CONSENT_KEY}_at`,
      new Date().toISOString(),
    );
  } catch {
    /* ignore */
  }
}
