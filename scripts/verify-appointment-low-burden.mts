import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const component = readFileSync('src/components/workflows/AppointmentWorkspace.tsx', 'utf8')
const appointmentsPage = readFileSync('src/app/workspace/appointments/page.tsx', 'utf8')
const companion = readFileSync('src/components/workflows/AICompanion.tsx', 'utf8')
const appointmentCoverage = readFileSync('src/components/workflows/AppointmentCoveragePanel.tsx', 'utf8')
const upcomingAppointmentSummary = readFileSync('src/components/app-shell/UpcomingAppointmentSummary.tsx', 'utf8')

// Preparation is generated from the existing care record; no appointment form is required.
assert.ok(component.includes('Your visit summary'))
assert.ok(component.includes("getJSON('/appointment-workspaces/preparation-brief?window_days=90')"))

// Appointment preparation must fail closed when the shared LCR retrieval is partial or missing.
assert.ok(component.includes('living_care_record_context'), 'appointment preparation must consume shared Care Record coverage');
assert.ok(component.includes('retrieval_projection_complete !== true'), 'appointment preparation must disclose incomplete Care Record projection');
assert.ok(component.includes('schema_status !== "complete"'), 'appointment preparation must disclose partial Care Record schema coverage');
assert.ok(component.includes('brief.living_care_record_context == null'), 'missing coverage metadata must not be interpreted as a complete record');
assert.ok(component.includes('missing_required_sources?.length'), 'required source failures must be disclosed');
assert.ok(component.includes('Some parts of your Care Record could not be fully checked'), 'partial coverage must be explained in caregiver language');
assert.ok(component.includes('selectNextAppointment'))
assert.ok(component.includes('expected_revision: appointmentRevision'), 'lifecycle updates must send the loaded appointment revision')
assert.ok(component.includes('body.scheduled_at_local = rescheduleDate'), 'rescheduling must preserve local wall time for server-side zone resolution')
assert.ok(component.includes('Clinic or appointment time zone (IANA)'), 'caregivers must explicitly provide the appointment time zone when needed')
assert.ok(component.includes('appointmentTimeLabel'), 'appointment times must be displayed in their recorded time zone or explicitly as UTC')
assert.ok(component.includes('body.scheduled_date = rescheduleDateOnly'), 'date-only appointment changes must remain dates, not midnight timestamps')
// An existing scheduled visit gets a durable preparation workspace automatically.
// No appointment form or voice capture is required.
assert.ok(component.includes("postJSON('/appointment-workspaces/ensure-upcoming', {})"))
assert.ok(component.includes('Prepare and persist the workspace automatically'))
assert.ok(component.includes('This creates continuity workspace only; it does not book a visit.'))
assert.ok(component.includes('You do not have to fill in forms before, during or after a visit.'))
assert.ok(component.includes('You do not need to rewrite information already in your Care Record'))
assert.ok(component.includes('brief.prior_decisions?.length'))
assert.ok(component.includes('brief.decision_outcomes?.length'))
assert.ok(component.includes('Changes since the previous recorded visit'), 'changes should be anchored to the previous visit when its date is known')
assert.ok(component.includes('There is no earlier appointment date to compare these updates with. We are showing the most recent saved care information instead.'), 'the brief must disclose its bounded recent-history fallback')
assert.ok(component.includes('item.recorded_by_role === \'caregiver\' ? \'Shared by a caregiver\''), 'care-event summaries must retain reporter attribution')
assert.ok(component.includes('item.evidence_ids?.length ? \'Related note or document available\''), 'care-event summaries must show whether source evidence is linked')
assert.ok(component.includes('brief.open_loops?.length'))
assert.ok(component.includes('appointment_needs?: Array<'))
assert.ok(component.includes('Appointment details to check'))
assert.ok(component.includes('brief.appointment_needs?.length'))
assert.ok(component.includes('brief.documents?.length'))

// Switching caregiver/person cannot leave the previous visit visible during a new load.
assert.ok(component.includes('setBrief(null)'))
assert.ok(component.includes('setRecord(null)'))
assert.ok(component.includes('setOutcomeProposals([])'))
// A workspace must remain attached to the selected appointment; unlinked notes are not reused.
assert.match(component, /items\s*\.filter\(item => item\.appointment_id === appointmentId\)/, 'the latest workspace must be selected only from records linked to the chosen appointment');
assert.match(component, /latestWorkspaceForAppointment\(items, selectedAppointmentId\)/, 'the selected appointment must resolve to its newest persisted workspace revision');
assert.ok(!component.includes('items.find(item => !item.appointment_id)'), 'unlinked workspaces must not be reused as appointment records')
assert.ok(component.includes('setRecord(null)'))

// Follow-ups retain their appointment/workspace lineage in the caregiver view.
assert.ok(component.includes('appointment_id?: string | null'))
assert.ok(component.includes('source_workspace_id?: string | null'))
assert.ok(component.includes('brief.appointments.find(appointment => appointment.source_id === item.appointment_id)'))
assert.ok(companion.includes("appointment_workspace: 'Appointment notes'"), 'Companion citations must identify caregiver-authored appointment workspaces');
assert.ok(companion.includes("appointment_workspace_revision: 'Earlier appointment notes'"), 'Companion citations must distinguish earlier appointment-note versions');

assert.ok(component.includes('A Confirmed booking status means a caregiver recorded that the provider confirmed the appointment.'), 'appointment records must distinguish caregiver-reported confirmation from SolenOS provider contact')
// Capture is optional. Voice capture is intentionally not part of this release.
assert.ok(component.includes('You can leave this empty and return later.'))
assert.ok(component.includes('You can leave notes empty.'))
assert.ok(!component.includes('navigator.mediaDevices.getUserMedia'))
assert.ok(!component.includes('MediaRecorder'))

// After-visit details are persisted, then proposed for explicit caregiver review.
assert.ok(component.includes("getJSON('/appointment-workspaces/' + encodeURIComponent(recordId) + '/outcome-draft')"))
assert.ok(component.includes("postJSON('/appointment-workspaces/' + encodeURIComponent(record.id) + '/outcome-proposals', {})"))
assert.ok(component.includes("if (stage === 'after')"))
assert.ok(component.includes('Nothing is added to your Care Record until you review and approve a suggested detail.'))
assert.ok(component.includes('Each item is connected to the appointment information it came from.'))

// Failures remain visible and the caregiver can retry without losing saved notes.
assert.ok(component.includes('Your appointment note is still saved, but we couldn’t load its details. Try refreshing.'))
assert.ok(component.includes('Some saved appointment details could not be refreshed. Your saved information has not been changed. Try again.'))
assert.ok(component.includes('setReloadToken(value => value + 1)'))
assert.ok(component.includes('Try again'))
assert.ok(component.includes("getJSON('/appointment-workspaces/' + encodeURIComponent(recordId) + '/outcome-proposals')"), 'manual refresh must reload saved review proposals as well as the outcome draft')
assert.ok(component.includes('Saved appointment information could not be fully refreshed. Your saved notes have not been changed. Try again.'), 'refresh failures must be visible without implying saved notes were lost')

// The actual routed appointment page opens directly onto the prepared brief.
assert.ok(component.includes('const [open, setOpen] = useState(true)'), 'the caregiver must not need an extra click to see appointment continuity');
assert.ok(component.includes("recorded.find(item => ['completed', 'resolved', 'historical']"), 'the most recent completed appointment must remain available for after-visit continuity');
assert.ok(component.includes('if (!appointmentId) return null'), 'an appointment workspace must not be selected when no appointment is selected')
assert.ok(component.includes("latest?.status === 'outcome_pending'") && component.includes("latest?.payload?.captureStage === 'after'"), 'the after-visit stage must be restored from the linked workspace without inferring attendance')
assert.ok(component.includes('latest?.status === \'outcome_pending\'') && component.includes('latest?.payload?.captureStage === \'after\''), 'after-visit recovery must preserve the explicit workspace state');
assert.ok(component.includes('We couldn’t find an existing appointment to add this note to. No new appointment was created.'), 'notes must not create a disconnected appointment workspace');
assert.ok(component.includes("brief.appointment_context_status?.code === 'date_unknown'"), 'unknown appointment dates must be explicit');
assert.ok(component.includes("brief.appointment_context_status?.code === 'cancelled'"), 'cancelled appointments must not appear as active bookings');
assert.ok(component.includes("brief.appointment_context_status?.code === 'rescheduled'"), 'rescheduled appointments must be distinguishable');
assert.ok(component.includes("brief.appointment_context_status?.code === 'occurred'"), 'occurred appointments must be distinguishable');
assert.ok(component.includes("brief.appointment_context_status?.code === 'overdue'"), 'past appointment dates must not be treated as proof of attendance');
assert.ok(component.includes('appointment_recorded_events'), 'caregiver-recorded visits and clinic discussions must be recognised from existing care history');
assert.ok(component.includes("brief.appointment_context_status?.code === 'visit_recorded'"), 'recorded visit events must not be represented as external bookings');
assert.ok(component.includes("updateAppointmentLifecycle('completed')"), 'caregiver confirmation must be required before an overdue appointment is marked as occurred');
assert.ok(component.includes("brief.lcr_retrieval_status?.status === 'failed'"), 'technical retrieval failures must not appear as empty history');
assert.ok(component.includes("brief?.source_coverage?.documents === 'failed'"), 'document retrieval failures must not be shown as an empty document list');
assert.ok(component.includes('We couldn’t load all of your Care Record.') && component.includes('Try again'), 'failed and partial care-record retrieval must have a caregiver-friendly retry action');
assert.ok(component.includes('We couldn’t load your saved documents. They may still be there.') && component.includes('Try again'), 'document retrieval failures must have a caregiver-friendly retry action');
assert.ok(component.includes('professionalStatement') && component.includes('recordedDecisions') && component.includes('recordedInstructions') && component.includes('unansweredQuestions'), 'optional after-visit capture must preserve separate professional statements, decisions, instructions and unanswered questions');
assert.ok(component.includes('followUps: appointmentFollowUpsFromText(followUps, record?.payload, record?.id || appointmentId)'), 'explicit follow-ups must sync into existing Open Loop records while preserving their identities and metadata');
assert.ok(component.includes("const appointmentFollowUpText = (payload?: Record<string, unknown>)"), 'saved follow-ups must be restored after refresh');
assert.ok(component.includes("owner_role: typeof prior?.owner_role === 'string' ? prior.owner_role : 'unassigned'"), 'follow-up owners must preserve a previously recorded owner and otherwise remain unassigned');
assert.ok(component.includes('Unassigned work stays unassigned.'), 'SolenOS must not silently assign follow-up responsibility to the caregiver');
assert.ok(component.includes('extractAttachedDocument(file, \'upload\')'), 'appointment documents must use the existing durable evidence upload workflow');
assert.ok(component.includes('attachedEvidenceIds'), 'appointment document evidence IDs must persist with the workspace')
assert.ok(component.includes('Try adding the saved document again'), 'a failed appointment link must be recoverable without re-uploading the original')
assert.ok(component.includes('Add to this appointment'), 'existing care documents must be attachable without re-uploading')
assert.ok(component.includes("brief?.source_coverage?.documents === 'restricted'"), 'document attachment must respect caregiver document permissions')
assert.ok(component.includes('Documents for this appointment'), 'documents linked to the selected visit must be distinguished from other care documents')
assert.ok(component.includes("updateAppointmentLifecycle('cancelled')") && component.includes("updateAppointmentLifecycle('rescheduled')"), 'caregiver-recorded cancellation and rescheduling must be supported')
assert.ok(component.includes("patchJSON('/appointments/' + encodeURIComponent(appointmentId) + '/booking-status'"), 'booking status must be editable from the persistent appointment workspace')
assert.ok(component.includes('Manually record an appointment'), 'caregivers must be able to create appointments without using the Companion proposal flow')
assert.ok(component.includes('Save appointment · Not Booked'), 'manual appointment creation must never imply that a provider booking exists')
assert.ok(component.includes('A Confirmed booking status means a caregiver recorded that the provider confirmed the appointment.'), 'manual appointment lists must distinguish booking state from visit state')
assert.ok(component.includes("postJSON('/appointments', body)"), 'manual appointment creation must use the backend appointment record')
assert.ok(component.includes('idempotency_key: manualAppointmentIdempotencyKey'), 'manual appointment creation must be retry-safe')
assert.ok(component.includes('booking_contact: manualBookingContact.trim()'), 'manual appointment creation must persist provider contact details')
assert.ok(component.includes('booking_instructions: manualBookingInstructions.trim()'), 'manual appointment creation must persist booking instructions')
assert.ok(component.includes("status: manualAppointmentDate ? 'scheduled' : 'date_unknown'"), 'manual creation must preserve unknown appointment dates instead of inventing one')
assert.ok(component.includes("updateAppointmentBookingStatus('booking_requested')"), 'caregivers must be able to record a booking request after leaving the proposal flow')
assert.ok(component.includes("updateAppointmentBookingStatus('confirmed')"), 'provider confirmation must be an explicit caregiver action in the persistent workspace')
assert.ok(component.includes('Current booking status:'), 'the appointment workspace must show the actual booking state')
assert.ok(component.includes('Organize, prepare, track and follow through on healthcare appointments without losing important care information.'), 'the appointment workspace must express the MVP product promise')
assert.ok(component.includes('Record provider confirmation'), 'the workspace must collect provider confirmation separately from appointment attendance')
assert.ok(component.includes('Manage this appointment'), 'caregivers must be able to select an appointment other than the next upcoming visit')
assert.ok(component.includes('refreshSavedWorkspace(created.id)'), 'a newly created manual appointment must become the selected preparation record')
const saveNoteStart = component.indexOf('const saveNote = async () =>');
const saveNoteEnd = component.indexOf('const selectedAppointmentEvidenceIds', saveNoteStart);
const saveNoteSource = component.slice(saveNoteStart, saveNoteEnd);
assert.ok(saveNoteStart >= 0 && saveNoteEnd > saveNoteStart, 'appointment save handler must remain identifiable');
assert.ok(!saveNoteSource.includes("/lifecycle', { status: 'completed'"), 'saving notes must not automatically mark an appointment as completed');
assert.ok(component.includes('Confirm the visit occurred'), 'attendance confirmation must be an explicit caregiver action');
assert.ok(component.includes('existingPayload?: Record<string, unknown>'), 'follow-up serialization must receive the previous persisted payload');
assert.ok(component.includes("appointment-follow-up:' + identity + ':' + (index + 1)"), 'new follow-ups need stable workspace-scoped IDs');
assert.ok(component.includes("status: typeof prior?.status === 'string' ? prior.status : 'not_recorded'"), 'editing follow-up wording must preserve its saved status');
assert.ok(component.includes("owner_role: typeof prior?.owner_role === 'string' ? prior.owner_role : 'unassigned'"), 'editing follow-up wording must preserve its recorded owner and never default responsibility to the caregiver');
assert.ok(component.includes('selectedAppointmentStatus'), 'workspace generation must use the selected appointment lifecycle');
assert.ok(component.includes('generated.workspace?.appointment_id === selectedAppointmentId'), 'auto-prepared workspace must belong to the selected appointment');
assert.ok(!component.includes('QwenAssistPanel'), 'appointment continuity must not depend on a separate chatbot panel');
assert.ok(!component.includes('MediaRecorder') && !component.includes('getUserMedia'), 'voice capture remains deferred');
assert.ok(component.includes("brief.next_appointment.scheduled_at ? 'Next appointment recorded' : 'Appointment · date not recorded'"), 'unknown dates must not be labelled as scheduled visits');
assert.ok(component.includes('A Confirmed booking status means a caregiver recorded that the provider confirmed the appointment.'), 'recorded appointments must not be represented as independently verified external bookings');

console.log('PASS: automatic appointment continuity, explicit lifecycle states, optional text/document capture, provenance review and retry handling')

assert.ok(appointmentsPage.includes('addEventListener("personIdChanged", resetAppointmentWorkspace)') && appointmentsPage.includes("<AppointmentWorkspace key={scopeEpoch} />"), "the appointment route must remount and clear prior-person state when the active care session changes");
assert.ok(component.includes("await ensureAnonymousSession()\n        if (cancelled) return\n        const [briefResult, workspaceResult]"), "a cancelled appointment load must stop before requesting the next caregiver's appointment data");
assert.ok(component.includes("const generated = await postJSON('/appointment-workspaces/ensure-upcoming', {}) as { workspace?: WorkspaceRecord | null }\n              if (cancelled) return"), "a stale appointment load must not continue auto-creating or attaching a workspace after the care session changes");



assert.ok(component.includes("care_intelligence_decisions"), "appointment preparation must receive current CIDE decisions");
assert.ok(component.includes("Care concerns and changes to discuss"), "the visit summary must surface CIDE findings and next steps");
assert.ok(component.includes("source_scan_truncated") && component.includes("This does not mean there are no concerns"), "incomplete or unavailable decision context must not be presented as a clear result");

assert.ok(component.includes('Track a test, result, referral or hospital stay'), 'caregivers must be able to enter structured healthcare interactions without leaving the appointment workflow');
assert.ok(component.includes('healthcareInteractionPayload'), 'structured healthcare details must be included in the persisted workspace payload');
assert.ok(component.includes('result_available') && component.includes('reviewed') && component.includes('action_documented'), 'investigation results must distinguish availability from reported review and follow-through');
assert.ok(component.includes('receipt_confirmed') && component.includes('Appointment scheduled') && component.includes('Reported completed'), 'referrals must expose sent, received, scheduled and reported-completed states');
assert.ok(component.includes('discharge_instructions') && component.includes('hospital_discharge'), 'hospital discharge instructions must remain structured and attributable');
assert.ok(component.includes('follow_up_required') && component.includes('Who is expected to take the next step?'), 'explicit responsibility and follow-up intent must be capturable without default assignment');
assert.ok(component.includes('restoreHealthcareInteraction(latest.payload)'), 'structured healthcare details must survive refresh and reopening');
assert.ok(component.includes('A result being available does not mean it has been reviewed'), 'the caregiver interface must not conflate result availability with review');

assert.ok(component.includes('Questions that still need an answer'), 'unresolved consultation questions must be capturable in the appointment workflow');
assert.ok(component.includes('intended_answerer_label') && component.includes('awaiting_response') && component.includes('unable_to_confirm'), 'unresolved questions must retain answerer context and distinguish waiting from unknown outcomes');
assert.ok(component.includes('healthcareQuestions.filter(item => item.question.trim())'), 'structured unresolved questions must persist with the appointment workspace');
assert.ok(component.includes('healthcare_interaction.questions?.map'), 'saved unresolved questions must be visible in outcome review');

assert.ok(component.includes('Who is responsible for following this up?'), 'question follow-up ownership must be separate from the person expected to answer');
assert.ok(component.includes('Follow-up owner:'), 'the saved outcome must display the assigned follow-up owner');

assert.ok(component.includes('When did the result become available?') && component.includes('When was the result reported as reviewed?'), 'investigation event times must distinguish result arrival from reported review');
assert.ok(component.includes('When was the referral issued?') && component.includes('When was it sent to the receiving provider?'), 'referral event times must preserve issue and transmission chronology');
assert.ok(component.includes('result_received_at: item.result_received_at ? new Date(item.result_received_at).toISOString()'), 'investigation event times must persist as timezone-aware instants');
assert.ok(component.includes('issued_at: item.issued_at ? new Date(item.issued_at).toISOString()'), 'referral event times must persist as timezone-aware instants');

assert.ok(component.includes('Reason for admission (optional)') && component.includes('Where was the person discharged to? (optional)'), 'hospital transitions must capture the reason for admission and discharge destination');
assert.ok(component.includes('admitted_at: admittedAt ? new Date(admittedAt).toISOString()') && component.includes('discharged_at: dischargedAt ? new Date(dischargedAt).toISOString()'), 'admission and discharge event times must persist');
assert.ok(component.includes('Hospital stay details'), 'hospital transition details must remain visible in encounter review');

assert.ok(component.includes('Caregiver response (optional)'), 'recommendations must distinguish caregiver response from the professional recommendation');
assert.ok(component.includes('Who is responsible for the next step? (optional)'), 'recommendations and discharge instructions must support explicit next-step ownership');
assert.ok(component.includes('Target date (optional)'), 'recommendations and discharge instructions must support optional due dates');
assert.ok(component.includes('Caregiver response not recorded'), 'recommendation acceptance must not be inferred when no response was recorded');

assert.ok(component.includes("item.owner ? ' · Owner: '") && component.includes("item.due_at ? ' · Target: '"), 'investigation and referral follow-through owners and target dates must be visible in outcome review');

assert.ok(component.includes("status: typeof item.status === 'string' ? item.status : 'unknown'"), 'older saved healthcare records must reopen with an explicit unknown status rather than an uncontrolled select');

assert.ok(component.includes('These notes are from before a later change to the Care Record'), 'stale appointment notes must be visibly historical');
assert.ok(component.includes('We could not confirm whether these notes still reflect the latest information'), 'unknown appointment freshness must not be presented as current');
const staleWarningIndex = component.indexOf('A change to the Care Record or linked appointment may affect these notes');
const outcomePanelIndex = component.indexOf("outcome?.status === 'ready_for_review'");
assert.ok(staleWarningIndex >= 0 && outcomePanelIndex > staleWarningIndex, 'a stale appointment workspace warning must be visible before the caregiver opens outcome review');
assert.ok(component.includes('aria-live="polite"'), 'appointment freshness changes must be announced to assistive technology');

assert.ok(component.includes("getJSON('/appointment-workspaces/' + encodeURIComponent(recordId)) as Promise<WorkspaceRecord>"), 'refreshing appointment information must recheck workspace freshness, not only the outcome draft');
assert.ok(component.includes("if (recordResult.status === 'fulfilled') setRecord(recordResult.value)"), 'freshness refresh results must update the visible workspace record');

assert.ok(component.includes('Link a supporting document (optional)'), 'each healthcare item must be able to link its own supporting document');
assert.ok(component.includes('selectedEvidenceIds || []') && component.includes('evidence_ids } : entry'), 'item-level evidence selections must persist with the corresponding investigation, referral, recommendation, instruction or question');
assert.ok(component.includes('A document is source material; it does not by itself verify the summary above'), 'linking a document must not be presented as clinical verification');

assert.ok(component.includes('Supporting document: '), 'outcome review must identify the source document linked to a healthcare item');
assert.ok(component.includes('healthcareEvidenceSummary(item.evidence_ids)'), 'supporting document provenance must be shown for every healthcare item type');

assert.ok(component.includes("import AppointmentCoveragePanel from '@/components/workflows/AppointmentCoveragePanel'"), 'appointment workspace must expose explicit coverage controls');
assert.ok(component.includes('<AppointmentCoveragePanel appointmentId={appointmentId} />'), 'coverage controls must be bound to the selected appointment');
assert.ok(appointmentCoverage.includes('/caregiver/adaptation/appointment-coverage'), 'coverage panel must load persisted coverage for the authenticated caregiver');
assert.ok(appointmentCoverage.includes('coverage_role: role'), 'coverage must distinguish attendance, transport, preparation, follow-up and supervision');
assert.ok(appointmentCoverage.includes('decision, timezone:'), 'the assigned caregiver must explicitly accept or decline');
assert.ok(appointmentCoverage.includes('Coverage is not confirmed until that caregiver accepts'), 'pending proposals must never be presented as confirmed coverage');
assert.ok(appointmentCoverage.includes('appointment creator is not assumed to be the attendee'), 'appointment authorship must not imply responsibility');

assert.ok(component.includes("brief.appointment_context_status?.dependency_review_required === true"), 'appointments withheld after a correction must be clearly explained even when other follow-ups are present');
assert.ok(component.includes("temporarily left out of this visit summary until the appointment details have been reviewed"), 'the caregiver must understand why the appointment is not included');

assert.ok(upcomingAppointmentSummary.includes('brief?.appointment_context_status?.dependency_review_required === true'), 'the home appointment summary must treat correction-withheld appointments as incomplete');
assert.ok(upcomingAppointmentSummary.includes('Appointment details are temporarily withheld while a care-record correction is reviewed.'), 'the home summary must distinguish a correction review from a failed source check');


const appointmentRequestPanel = readFileSync('src/components/workflows/AppointmentRequestPanel.tsx', 'utf8')
assert.ok(appointmentsPage.includes('AppointmentRequestPanel'), 'the appointment request flow must be reachable from the appointments route')
assert.ok(appointmentRequestPanel.includes("postJSON('/appointment-proposals/generate'"), 'appointment requests must use the server-governed proposal endpoint')
assert.ok(appointmentRequestPanel.includes('provider_resolution.candidates'), 'provider selection must use only candidates returned from the care recipient scoped server context')
assert.ok(appointmentRequestPanel.includes('booking_channel') && appointmentRequestPanel.includes('availability'), 'the UI must preserve unknown booking channel and availability rather than claiming external confirmation')
assert.ok(appointmentRequestPanel.includes("parsed.protocol === 'https:' || parsed.protocol === 'http:'"), 'external booking links must reject non-web protocols')
assert.ok(appointmentRequestPanel.includes("if (!confirmedByProvider)"), 'an appointment cannot be marked confirmed until the caregiver reports provider confirmation')
assert.ok(appointmentRequestPanel.includes("postJSON('/appointments'"), 'provider-confirmed appointments must use the existing governed appointment persistence route')
assert.ok(appointmentRequestPanel.includes("status: 'date_unknown'"), 'saving an appointment plan must not invent a booked date')
assert.ok(appointmentRequestPanel.includes('Save appointment plan · Not Booked'), 'caregivers must be able to save a proposal before provider confirmation')
assert.ok(appointmentRequestPanel.includes("status: 'booking_requested'"), 'caregivers must be able to record that they requested an appointment')
assert.ok(appointmentRequestPanel.includes('Record that you requested the appointment'), 'booking-request status must be an explicit caregiver action')
assert.ok(appointmentRequestPanel.includes("patchJSON('/appointments/' + encodeURIComponent(appointment.id) + '/booking-status'"), 'provider confirmation must be recorded through the separate booking lifecycle endpoint')
assert.ok(appointmentRequestPanel.includes('idempotency_key: createIdempotencyKey'), 'appointment creation retries must reuse the same idempotency key')
assert.ok(appointmentRequestPanel.includes('booking_instructions: bookingInstructions.trim()'), 'caregiver-supplied booking instructions must persist with the appointment')
assert.ok(appointmentRequestPanel.includes('confirmation_method: confirmationMethod'), 'the provider confirmation channel must be recorded')
assert.ok(appointmentRequestPanel.includes('confirmation_note: confirmationNote.trim()'), 'the caregiver must record what the provider confirmed')
assert.ok(appointmentRequestPanel.includes("status: 'scheduled'"), 'a provider-confirmed appointment must have an explicit known date')
assert.ok(appointmentRequestPanel.includes("body.scheduled_at_local = appointmentDate + 'T' + appointmentTime + ':00'"), 'exact appointment times must be sent as local wall times for server-side DST validation')
assert.ok(appointmentRequestPanel.includes('scheduled_at_timezone = appointmentTimezone.trim()'), 'exact appointment times must carry an explicit IANA time zone')
assert.ok(appointmentRequestPanel.includes('appointmentTime && !appointmentTimezone.trim()'), 'an exact appointment time cannot be saved without its time zone')
assert.ok(appointmentRequestPanel.includes('SolenOS did not contact or verify the provider'), 'the caregiver UI must not imply that SolenOS completed or independently verified a booking')
assert.ok(appointmentRequestPanel.includes('SolenOS has not verified them'), 'caregiver-supplied contact details and instructions must not be presented as verified provider integrations')
assert.ok(appointmentRequestPanel.includes('Suggested appointments') && appointmentRequestPanel.includes('Needs your review'), 'generated appointments must be visually separated as suggestions awaiting caregiver review')
assert.ok(appointmentRequestPanel.includes('Review appointment') && appointmentRequestPanel.includes('Not now'), 'the suggestion card must offer a clear review action and a low-pressure dismissal')
assert.ok(appointmentRequestPanel.includes('Appointment date') && appointmentRequestPanel.includes('Not booked'), 'an unbooked suggestion must explicitly state that no date is booked')
assert.ok(appointmentRequestPanel.includes('What to ask when booking'), 'the review screen must provide concise practical booking guidance')
assert.ok(appointmentRequestPanel.includes('Already received confirmation from the provider?'), 'confirmed appointment capture must remain separate from the suggestion state')
assert.ok(appointmentRequestPanel.includes('appointment was suggested from the care update'), 'the card must explain why it was suggested without presenting a clinical conclusion')
assert.ok(!appointmentRequestPanel.includes('provider directory') && !appointmentRequestPanel.includes('insurance verification'), 'the MVP must not introduce provider discovery or insurance integration scope')

console.log('PASS: caregiver-led appointment proposal, saved-provider selection, manual provider contact and explicit confirmation boundary')
