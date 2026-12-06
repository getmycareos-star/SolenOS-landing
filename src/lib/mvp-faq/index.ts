/**
 * SolenOS MVP FAQ — trust & expectations for early caregivers.
 * SoT: docs/02-product/solenos-mvp-faq.md
 *
 * Home shows a short excerpt; Help Center shows the full set.
 * Not a legal wall. Not mandatory onboarding.
 */

export const MVP_FAQ_PURPOSE =
  "Answer early-caregiver trust questions without onboarding friction or ChatGPT expectations.";

export const MVP_FAQ_PHILOSOPHY =
  "SolenOS is not trying to know everything. It is trying to preserve what matters.";

export type MvpFaqItem = {
  id: string;
  question: string;
  paragraphs: readonly string[];
  bullets?: readonly string[];
  links?: readonly { href: string; label: string }[];
};

/** 5–7 most important — Home Screen only */
export const HOME_FAQ_IDS = [
  "what-is-solenos",
  "not-medical-service",
  "early-version",
  "can-misunderstand",
  "is-free",
  "stores-information",
  "gets-something-wrong",
] as const;

export const MVP_FAQ_ITEMS: readonly MvpFaqItem[] = [
  {
    id: "what-is-solenos",
    question: "What is SolenOS?",
    paragraphs: [
      "SolenOS helps caregivers keep important care information together and notice changes over time.",
      "It brings together notes, documents, and updates so you can see what is happening.",
      "SolenOS is designed to help caregivers understand:",
    ],
    bullets: [
      "what happened",
      "what changed",
      "what is known",
      "what is unclear",
      "what information may need attention",
    ],
  },
  {
    id: "not-medical-service",
    question: "Is SolenOS a healthcare or medical service?",
    paragraphs: [
      "No.",
      "SolenOS is not a replacement for doctors, nurses, healthcare professionals, or emergency services.",
      "SolenOS helps keep care information together so caregivers can make sense of it.",
      "Medical decisions should always involve appropriate healthcare professionals.",
    ],
  },
  {
    id: "not-ai-doctor",
    question: "Is SolenOS an AI doctor?",
    paragraphs: [
      "No.",
      "SolenOS does not diagnose conditions, prescribe treatments, or determine medical decisions.",
      "It helps keep care information together and point out details you may want to discuss with a healthcare professional.",
    ],
  },
  {
    id: "early-version",
    question: "Why is SolenOS an early version?",
    paragraphs: [
      "Caregiving situations are complex.",
      "To understand someone's care, we need details from different times and the knowledge of people who know them.",
      "This early version helps us learn how technology can better support caregivers.",
      "As an early user, your feedback helps improve how SolenOS understands real caregiving situations.",
    ],
  },
  {
    id: "can-misunderstand",
    question: "Can SolenOS misunderstand information?",
    paragraphs: [
      "Yes. SolenOS is still learning.",
      "It may miss an important detail, misunderstand a note, need more information, or explain something poorly.",
      "If something does not look correct, tell us. Your corrections help improve SolenOS.",
    ],
  },
  {
    id: "why-use-early",
    question: "Why should I use SolenOS if it is still improving?",
    paragraphs: [
      "Even in this early stage, SolenOS can bring scattered care information together and make it easier to see important events, changes, questions that still need answers, and details that need checking.",
      "The goal is not to replace human judgment.",
      "The goal is to reduce the burden of trying to remember everything alone.",
    ],
  },
  {
    id: "is-free",
    question: "Is SolenOS free?",
    paragraphs: [
      "Yes. During the early access period, SolenOS is free for caregivers who want to help us improve the experience.",
      "Future pricing decisions will depend on what we learn from caregivers and how the product develops.",
    ],
  },
  {
    id: "what-can-add",
    question: "What information can I add to SolenOS?",
    paragraphs: [
      "You can add care notes, observations, documents, important updates, changes in daily routines, and questions you want to remember.",
      "You do not need to write in a specific format. Share information naturally.",
    ],
  },
  {
    id: "upload-document",
    question: "What happens when I upload a document?",
    paragraphs: [
      "SolenOS reads information from your document and suggests details for your Care Record. Review each suggestion before adding it.",
      "The goal is not just to shorten a document.",
      "It looks for events, changes, decisions, results, and details that need checking. Review the suggestions because SolenOS may get something wrong.",
    ],
  },
  {
    id: "stores-information",
    question: "Does SolenOS store my information?",
    paragraphs: [
      "SolenOS saves the details you share in your Care Record.",
      "Please only upload information you are comfortable storing.",
      "For more details, see the Privacy Policy and Terms of Service.",
    ],
    links: [
      { href: "/privacy", label: "Privacy Policy" },
      { href: "/terms", label: "Terms of Service" },
    ],
  },
  {
    id: "who-can-see",
    question: "Who can see my information?",
    paragraphs: [
      "Your information is private to your SolenOS account unless you choose to share it.",
    ],
  },
  {
    id: "gets-something-wrong",
    question: "What should I do if SolenOS gets something wrong?",
    paragraphs: [
      "Tell us. Feedback is one of the most important parts of improving SolenOS.",
      "You can tell us what was wrong, what detail was missing, what was hard to understand, or what you expected SolenOS to notice.",
    ],
  },
  {
    id: "designed-for",
    question: "Who is SolenOS designed for?",
    paragraphs: [
      "SolenOS is designed for family caregivers supporting someone through changing care needs.",
      "Dementia care is an important starting point because it involves many challenges SolenOS is being built to support: changing needs, unanswered questions, sharing information, and decisions over time.",
    ],
  },
  {
    id: "not-replace-records",
    question: "Can SolenOS replace my notes or medical records?",
    paragraphs: [
      "No.",
      "SolenOS is not a replacement for official medical records.",
      "It helps caregivers keep the information they have about someone's care in one place.",
    ],
  },
  {
    id: "help-improve",
    question: "How can I help improve SolenOS?",
    paragraphs: [
      "Use it with real caregiving situations.",
      "Tell us what was helpful, what was confusing, what SolenOS misunderstood, and what you expected it to understand.",
      "Your feedback helps us improve SolenOS.",
    ],
  },
  {
    id: "vs-notes-app",
    question: "How is SolenOS different from a notes app?",
    paragraphs: [
      "A notes app stores what you write. SolenOS helps bring notes together and show how they relate to each other.",
      "SolenOS aims to show what happened, what changed, what decisions followed, what still needs checking, and how new details relate to earlier notes.",
      "The goal is to build a clearer picture of someone's care over time.",
    ],
  },
  {
    id: "vs-chatbot",
    question: "How is SolenOS different from a chatbot?",
    paragraphs: [
      "SolenOS is not designed to simply answer questions.",
      "A chatbot replies to messages. SolenOS keeps care information together so you can look back at what happened over time.",
      "Each update can add to the picture of what happened, what changed, what decisions were made, what happened next, and what still needs checking.",
      "The goal is continuity, not just conversation.",
    ],
  },
  {
    id: "understand-completely",
    question: "Does SolenOS understand my family member completely?",
    paragraphs: [
      "No. Every person's care journey is unique.",
      "SolenOS can only use the information you share and the details it has available.",
      "It may need more information to understand a situation better.",
      "The picture may become clearer as useful information is added over time.",
    ],
  },
  {
    id: "why-ask-questions",
    question: "Why does SolenOS sometimes ask questions?",
    paragraphs: [
      "Questions help fill in details that are missing.",
      "SolenOS does not ask questions just to keep you talking.",
      "It asks when a missing detail could change what it thinks happened.",
      "The goal is to make the picture clearer, not to ask you for details that are not needed.",
    ],
  },
  {
    id: "make-decisions",
    question: "Does SolenOS make decisions for me?",
    paragraphs: [
      "No.",
      "SolenOS does not make decisions on behalf of caregivers.",
      "Care decisions involve personal values, family circumstances, and healthcare professionals.",
      "SolenOS helps keep information together so caregivers can discuss choices with family members and healthcare professionals.",
    ],
  },
  {
    id: "tell-what-to-do",
    question: "Will SolenOS tell me what I should do?",
    paragraphs: [
      "No.",
      "SolenOS is designed to help caregivers understand situations, not replace human judgment.",
      "It may highlight things that changed, information that is missing, and questions worth discussing.",
      "It does not provide medical instructions or replace professional advice.",
    ],
  },
  {
    id: "misses-important",
    question: "What if SolenOS misses something important?",
    paragraphs: [
      "Tell us. Early versions improve through real caregiver feedback.",
      "If SolenOS misses an important detail, your correction helps us improve what it notices and how it explains things.",
    ],
  },
  {
    id: "trust-every-response",
    question: "Should I trust every SolenOS response?",
    paragraphs: [
      "No AI system should be trusted without judgment.",
      "Always check what SolenOS says against what you know and the original notes.",
      "SolenOS is meant to help you organize information. It does not replace what you know or advice from a healthcare professional.",
    ],
  },
  {
    id: "why-show-uncertainty",
    question: "Why does SolenOS show what it does not know?",
    paragraphs: [
      "Because families do not always have every detail.",
      "For example, a family may know a medicine changed but not whether that change caused something that happened later.",
      "SolenOS should show what was reported, what may be true, and what still needs checking instead of pretending to know.",
    ],
  },
  {
    id: "what-happens-to-info",
    question: "What happens to information I enter?",
    paragraphs: [
      "Information you provide helps create your Care Record.",
      "SolenOS uses these details to keep care information together and show how things change over time.",
      "You should only provide information you are comfortable storing.",
    ],
  },
  {
    id: "delete-information",
    question: "Can I delete my information?",
    paragraphs: [
      "During this early version, contact us at davidsolenos@gmail.com for help managing your information.",
    ],
  },
  {
    id: "shared-with-others",
    question: "Is my information shared with other people?",
    paragraphs: [
      "No. Your information is not shared with other users.",
      "Sharing should only happen when you choose to share information.",
    ],
  },
  {
    id: "upload-medical-docs",
    question: "Can I upload medical documents?",
    paragraphs: [
      "Yes. You may upload documents that help organize a person's care journey — such as discharge summaries, care instructions, medication information, or appointment notes.",
      "Always review important medical information with healthcare professionals.",
    ],
  },
  {
    id: "upload-everything",
    question: "Should I upload everything?",
    paragraphs: [
      "No. Adding more details does not always make the picture clearer.",
      "SolenOS focuses on details that may change the picture of someone's care — such as new symptoms, changes in what they can do, decisions, hospital visits, medicine changes, and changes in the help they need.",
    ],
  },
  {
    id: "small-amount",
    question: "What happens if I only enter a small amount of information?",
    paragraphs: [
      "That is okay. Caregivers often do not have time to organize everything.",
      "SolenOS should work with small updates. Even a simple observation can become useful when connected with future information.",
    ],
  },
  {
    id: "why-need-feedback",
    question: "Why does SolenOS need my feedback?",
    paragraphs: [
      "Because caregiving situations are difficult for technology to understand.",
      "Your feedback helps us improve what details we notice, how we describe changes, how we show what is not clear yet, and how information is presented.",
    ],
  },
  {
    id: "who-created",
    question: "Who created SolenOS?",
    paragraphs: [
      "SolenOS was created to help address a common challenge in caregiving:",
      "Families often know a great deal about someone's care, but those details can be spread across documents, conversations, and memories.",
      "SolenOS is being built to keep those details together over time.",
    ],
  },
  {
    id: "only-dementia",
    question: "Is SolenOS only for dementia caregivers?",
    paragraphs: [
      "Dementia care is an important starting point because it brings together many challenges: changing needs, unanswered questions, decisions over time, and coordination between family members and professionals.",
      "However, SolenOS is designed around changing care journeys more broadly.",
    ],
  },
  {
    id: "emergency",
    question: "What should I do in an emergency?",
    paragraphs: [
      "Do not use SolenOS for emergencies.",
      "If there is an urgent health or safety concern, contact appropriate emergency services or healthcare professionals.",
    ],
  },
  {
    id: "why-family-caregivers",
    question: "Why is SolenOS starting with family caregivers?",
    paragraphs: [
      "Family caregivers often keep track of a person's history, what they notice, decisions, daily changes, and important details.",
      "SolenOS is designed to support that invisible coordination work.",
    ],
  },
  {
    id: "long-term-goal",
    question: "What is the long-term goal of SolenOS?",
    paragraphs: [
      "The goal is to help families keep an accurate picture of how a person's care changes over time.",
      "Not just what information exists — but what changed, why it changed, what happened afterward, and what remains uncertain.",
    ],
  },
  {
    id: "how-thinks",
    question: "How does SolenOS understand information?",
    paragraphs: [
      "SolenOS does not simply summarize what you provide.",
      "It brings information together so families can see what happened, what changed, what decisions were made, what is known, what still needs checking, and what may need attention.",
      "SolenOS is designed to keep information organized, not pretend to know details that are missing.",
    ],
  },
  {
    id: "why-unclear",
    question: "Why doesn't SolenOS always give an answer?",
    paragraphs: [
      "Real caregiving situations are often uncertain.",
      "Sometimes the most helpful thing is to show what is known and what still needs checking.",
      "Showing what is not known helps prevent wrong assumptions.",
    ],
  },
  {
    id: "first-use-expect",
    question: "What should I expect when I first use SolenOS?",
    paragraphs: [
      "Because SolenOS is an early version, your first experience may vary.",
      "Some details may be clear, while others may need more information or a correction. Some parts of SolenOS are still being built.",
      "The value of SolenOS improves as it learns from real caregiving experiences.",
    ],
  },
  {
    id: "help-understand-better",
    question: "How can I help SolenOS understand my situation?",
    paragraphs: [
      "The most useful information usually includes what happened, when it happened, what changed, what was different before, what decisions were made, what happened afterward, and what questions you still have.",
      "You do not need to organize information perfectly. Describe the situation naturally.",
    ],
  },
  {
    id: "can-correct",
    question: "Can I correct SolenOS?",
    paragraphs: [
      "Yes. Correction is an important part of improving SolenOS.",
      "If something is wrong, tell us what we misunderstood, what detail was missing, and what SolenOS should have noticed.",
      "Caregiver knowledge is essential because families often know details that are not visible in documents.",
    ],
  },
  {
    id: "why-need-context",
    question: "Why can't SolenOS just summarize documents?",
    paragraphs: [
      "Documents contain information, but they do not always explain the full situation.",
      "A discharge summary may show a medication change, while a caregiver may know walking was improving before that change.",
      "Context helps create a clearer care story.",
    ],
  },
  {
    id: "improve-from-feedback",
    question: "Does SolenOS improve from caregiver feedback?",
    paragraphs: [
      "Feedback helps us understand where SolenOS needs improvement.",
      "Feedback may help improve future versions of SolenOS.",
      "Your personal care information is handled according to our Privacy Policy.",
    ],
    links: [{ href: "/privacy", label: "Privacy Policy" }],
  },
  {
    id: "who-not-for",
    question: "Who is SolenOS not designed for?",
    paragraphs: [
      "SolenOS cannot handle emergencies, diagnose health conditions, replace healthcare professionals, or make urgent medical decisions.",
      "It helps keep information about ongoing care together.",
    ],
  },
  {
    id: "caregiver-in-control",
    question: "Who makes decisions using SolenOS?",
    paragraphs: [
      "You do.",
      "SolenOS helps organize information and highlight questions.",
      "Caregivers, families, and healthcare professionals remain responsible for decisions.",
    ],
  },
] as const;

export function getHomeFaqItems(): MvpFaqItem[] {
  const byId = new Map(MVP_FAQ_ITEMS.map((item) => [item.id, item]));
  return HOME_FAQ_IDS.map((id) => byId.get(id)).filter(
    (item): item is MvpFaqItem => Boolean(item),
  );
}

export function getFullFaqItems(): readonly MvpFaqItem[] {
  return MVP_FAQ_ITEMS;
}

/** Current Capabilities — honest early-access transparency */
export const CURRENT_CAPABILITIES = {
  title: "SolenOS Current Capabilities",
  lead: "SolenOS is an early version. This page explains what currently works well and what is still improving.",
  philosophy: MVP_FAQ_PHILOSOPHY,
  worksWell: {
    title: "Currently works well",
    items: [
      "organizing submitted information",
      "creating timelines of care events",
      "identifying mentioned events",
      "highlighting missing information",
      "preserving what you add over time",
    ],
  },
  stillImproving: {
    title: "Still improving",
    items: [
      "understanding complex situations",
      "connecting long-term patterns",
      "interpreting ambiguous caregiver language",
      "understanding family dynamics",
      "wording and clarity of every response",
    ],
  },
  closing:
    "Your feedback helps us improve how SolenOS brings care information together and supports family caregivers.",
} as const;

export const GLOBAL_FEEDBACK_OPTIONS = [
  "Something isn't working",
  "Something is confusing",
  "I have an idea",
  "Something seems wrong with my care information",
  "Other",
] as const;

export const GLOBAL_FEEDBACK_PROMPT = "What would you like us to know?";
export const GLOBAL_FEEDBACK_LABEL = "Share feedback";
