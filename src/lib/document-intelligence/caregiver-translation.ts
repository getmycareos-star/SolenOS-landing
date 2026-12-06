import type {
  AppointmentInfo,
  CareInstruction,
  CareJourneyUnderstanding,
  MedicalEvent,
  MedicationInfo,
} from "./types";

/**
 * CAREGIVER TRANSLATION — turn medical language into caregiver understanding.
 * Never repeats medical language alone; it answers "what does this mean for
 * managing care?". Translation is illustrative of meaning, never a diagnosis,
 * treatment validation, or care decision.
 */

function medicationTranslation(med: MedicationInfo): string {
  const parts: string[] = [];
  parts.push(`${med.name} is mentioned in this document.`);
  switch (med.status) {
    case "new":
      parts.push("The document marks it as new. This does not confirm the current instructions; check with the person who prescribed it or a pharmacist before changing how it is given.");
      break;
    case "discontinued":
      parts.push("The document says it was stopped. This does not confirm the current instructions; check with the person who prescribed it or a pharmacist before changing how it is given.");
      break;
    case "dosage_changed":
      parts.push("The document shows a change in the dose. The current amount is not verified here; check with the person who prescribed it or a pharmacist before changing how it is given.");
      break;
    case "continuing":
      parts.push("The document suggests this medicine is still being used.");
      break;
    default:
      parts.push("Its current status is not stated clearly in this document.");
  }
  if (med.dose) parts.push(`Dose listed: ${med.dose}.`);
  if (med.frequency) parts.push(`How often it is taken: ${med.frequency}.`);
  if (med.duplicateDose) {
    parts.push("A possible extra or repeated dose is reported. This document does not say what should happen next. Contact the person who prescribed it or a pharmacist promptly for instructions.");
  }
  if (med.missedDose) {
    parts.push("A missed dose is reported. This document does not say whether another dose should be taken. Ask the person who prescribed it or a pharmacist what to do.");
  }
  if (med.refillProblem) {
    parts.push("The document mentions a problem getting a refill. Check that there is enough medicine and contact the pharmacy or prescriber if help is needed.");
  }
  if (med.unclearInstructions) {
    parts.push("The instructions are unclear in this document. Check the original prescription or ask the person who prescribed it or a pharmacist before relying on a dose or schedule.");
  }
  if (med.uncertainty) {
    parts.push("This document does not confirm the current medicine details. Check the name, dose, and reason for taking it against the prescription or with the person who prescribed it or a pharmacist.");
  }
  if (med.refill) parts.push("A refill is mentioned — plan to handle it before it runs out.");
  if (med.concern) parts.push("A concern is mentioned, such as a side effect or a problem when medicines are taken together. Keep this note and ask a healthcare professional if you are unsure what it means.");
  return parts.join(" ");
}

function eventTranslation(event: MedicalEvent): string {
  switch (event.kind) {
    case "hospital_visit":
      return `The document mentions a hospital visit${event.date ? ` on ${event.date}` : ""}. You can keep this with the other care notes.`;
    case "discharge":
      return `The document says the person left the hospital${event.date ? ` on ${event.date}` : ""}. Check the discharge instructions for any next steps.`;
    case "diagnosis":
      return `The document lists a diagnosis${event.date ? ` on ${event.date}` : ""}. This means it appears in the document; SolenOS has not checked or confirmed it.`;
    case "procedure":
      return `The document mentions a medical procedure${event.date ? ` on ${event.date}` : ""}. You can keep this with the other care notes.`;
case "provider_instruction":
      return `The document includes an instruction from a healthcare professional. Save the instruction so it is easy to find.`;
    default:
      return `The document mentions a care event${event.date ? ` on ${event.date}` : ""}. You can keep this with the other care notes.`;
  }
}

function appointmentTranslation(appointment: AppointmentInfo): string {
  const when = appointment.timeframe ? ` (${appointment.timeframe})` : "";
  const who = appointment.who ? ` with ${appointment.who}` : "";
  const prep = appointment.preparation ? ` ${appointment.preparation}` : "";
  switch (appointment.kind) {
    case "recommended_follow_up":
      return `The document recommends a follow-up${when}${who}.${prep}`;
    case "specialist_referral":
      return `The document mentions a referral to a specialist${when}${who}. Check whether an appointment needs to be arranged. Gather any notes or symptoms the specialist may need.${prep}`;
    case "upcoming_visit":
      return `The document mentions an upcoming visit${when}${who}.${prep}`;
    case "deadline":
      return `The document lists a deadline${when}. Check what needs to be done by then.${prep}`;
    case "family_discussion":
      return `A family discussion is mentioned${when}${who}: ${appointment.description}.${prep}`;
case "planned_care_decision":
      return `A planned care decision is mentioned${when}${who}: ${appointment.description}.${prep}`;
    default:
      return `The document mentions an upcoming appointment${when}${who}.${prep}`;
  }
}

function instructionTranslation(instruction: CareInstruction): string {
  switch (instruction.kind) {
    case "restriction":
      return `The document says: ${instruction.description}`;
    case "monitoring_requirement":
      return `The document says to keep an eye on this: ${instruction.description}`;
    case "warning_sign":
      return `The document lists this as a warning sign: ${instruction.description}`;
    case "recommended_action":
      return `The document recommends this: ${instruction.description}`;
case "provider_instruction":
      return `A healthcare professional gave this instruction: ${instruction.description}`;
    default:
      return `The document includes this instruction: ${instruction.description}`;
  }
}

/**
 * Build caregiver-facing plain-language understanding for a document.
 * Returns up to `max` lines; keeps the most decision-relevant items first.
 */
export function buildCaregiverTranslation(
  understanding: CareJourneyUnderstanding,
  max = 8,
): string[] {
  const lines: string[] = [];

  for (const med of understanding.medications) {
    lines.push(medicationTranslation(med));
  }
  for (const event of understanding.medicalEvents) {
    lines.push(eventTranslation(event));
  }
  for (const appointment of understanding.appointments) {
    lines.push(appointmentTranslation(appointment));
  }
  for (const instruction of understanding.careInstructions) {
    lines.push(instructionTranslation(instruction));
  }
  for (const person of understanding.people) {
    lines.push(`${person.name} is listed in this document as ${person.role}.`);
  }

  return lines.slice(0, max);
}

/** Build "what should I know / do next / questions remain" caregiver summary. */
export function buildCaregiverSummary(
  understanding: CareJourneyUnderstanding,
): {
  whatHappened: string[];
  whatChanged: string[];
  whatToKnow: string[];
  whatToDoNext: string[];
  questionsRemain: string[];
} {
  const whatHappened: string[] = [];
  for (const event of understanding.medicalEvents) {
    whatHappened.push(event.sourceText);
  }
  for (const med of understanding.medications) {
    whatHappened.push(med.sourceText[0] ?? `${med.name} mentioned.`);
  }

  const whatToKnow: string[] = [];
  for (const instruction of understanding.careInstructions) {
    whatToKnow.push(instructionTranslation(instruction));
  }
  for (const person of understanding.people) {
    whatToKnow.push(`${person.name} (${person.role}).`);
  }

  const whatToDoNext: string[] = [];
  for (const appointment of understanding.appointments) {
    whatToDoNext.push(appointmentTranslation(appointment));
  }
  for (const med of understanding.medications) {
    if (med.refill) {
      whatToDoNext.push(`Plan a refill for ${med.name}.`);
    }
  }

  return {
    whatHappened,
    whatChanged: [...understanding.whatChanged],
    whatToKnow,
    whatToDoNext,
    questionsRemain: [...understanding.uncertainties],
  };
}
