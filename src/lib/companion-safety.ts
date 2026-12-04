export interface CompanionSafetySignal {
  safety_note?: string | null
  reply?: string | null
}

/**
 * Only backend-classified emergency language should activate the emergency UI.
 * A generic "blocked" verdict also covers missing evidence and uncertainty.
 */
export function isEmergencyCompanionResponse(response: CompanionSafetySignal): boolean {
  const safetyNote = String(response.safety_note ?? '').toLowerCase()
  const reply = String(response.reply ?? '').trim().toLowerCase()

  return (
    safetyNote.includes('possible emergency language detected') ||
    safetyNote.includes('urgent human assessment is needed') ||
    reply.startsWith('this may be an emergency.')
  )
}


/**
 * Coverage copy is shown only when the response actually checked the record.
 * Emergency fast-paths deliberately skip retrieval; they must not imply that
 * saved notes or documents were inspected.
 */
export function shouldShowCompanionCoverage(responseMode?: string | null, coverageStatus?: string | null): boolean {
  return (
    responseMode !== 'deterministic_product_identity' &&
    responseMode !== 'deterministic_emergency_safety' &&
    coverageStatus !== 'not_retrieved_for_emergency'
  )
}
