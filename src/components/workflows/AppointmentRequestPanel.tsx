'use client'

import { useState } from 'react'
import { ensureAnonymousSession, postJSON, patchJSON } from '@/api/client'
import styles from './AppointmentRequestPanel.module.css'

type ProviderCandidate = {
  source_id: string
  provider_name?: string | null
  facility_name?: string | null
  location?: string | null
  timezone?: string | null
  prior_appointment_title?: string | null
  specialties?: string[]
  source_kind: string
}
type GeneratedProposal = {
  proposal: {
    title: string
    purpose?: string | null
    provider_name?: string | null
    location?: string | null
    unresolved_fields?: string[]
  }
  provider_resolution: {
    candidates: ProviderCandidate[]
    caregiver_selection_required: boolean
    booking_channel: string
    availability: string
    selected_candidate_source_id?: string | null
  }
}
type SavedAppointment = { id: string; title: string; revision: number; booking_status?: string }

const newAppointmentCreateKey = () => `appointment-create-${Date.now()}-${Math.random().toString(36).slice(2)}`

function safeBookingUrl(value: string): string | null {
  try {
    const parsed = new URL(value.trim())
    return parsed.protocol === 'https:' || parsed.protocol === 'http:' ? parsed.toString() : null
  } catch {
    return null
  }
}

export default function AppointmentRequestPanel() {
  const [requestText, setRequestText] = useState('')
  const [personName, setPersonName] = useState('')
  const [generated, setGenerated] = useState<GeneratedProposal | null>(null)
  const [reviewing, setReviewing] = useState(false)
  const [selectedSourceId, setSelectedSourceId] = useState('')
  const [providerName, setProviderName] = useState('')
  const [facilityName, setFacilityName] = useState('')
  const [providerLocation, setProviderLocation] = useState('')
  const [bookingDestination, setBookingDestination] = useState('')
  const [confirmedByProvider, setConfirmedByProvider] = useState(false)
  const [confirmationMethod, setConfirmationMethod] = useState<'phone' | 'provider_portal' | 'provider_email' | 'in_person' | 'other'>('phone')
  const [confirmationNote, setConfirmationNote] = useState('')
  const [bookingInstructions, setBookingInstructions] = useState('')
  const [appointmentDate, setAppointmentDate] = useState('')
  const [appointmentTime, setAppointmentTime] = useState('')
  const [appointmentTimezone, setAppointmentTimezone] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [saved, setSaved] = useState<SavedAppointment | null>(null)
  const [createIdempotencyKey, setCreateIdempotencyKey] = useState(() => newAppointmentCreateKey())

  const generateProposal = async () => {
    setBusy(true)
    setError('')
    setMessage('')
    setGenerated(null)
    setSaved(null)
    setCreateIdempotencyKey(newAppointmentCreateKey())
    setReviewing(false)
    setConfirmedByProvider(false)
    setConfirmationMethod('phone')
    setConfirmationNote('')
    setBookingInstructions('')
    setBookingDestination('')
    setAppointmentDate('')
    setAppointmentTime('')
    setAppointmentTimezone('')
    try {
      const session = await ensureAnonymousSession()
      setPersonName(session.person.name || '')
      const result = await postJSON('/appointment-proposals/generate', {
        request_text: requestText.trim(),
      }) as GeneratedProposal
      setGenerated(result)
      const selectedId = result.provider_resolution.selected_candidate_source_id || ''
      setSelectedSourceId(selectedId)
      const selected = result.provider_resolution.candidates.find(item => item.source_id === selectedId)
      setProviderName(selected?.provider_name || result.proposal.provider_name || '')
      setFacilityName(selected?.facility_name || '')
      setProviderLocation(selected?.location || result.proposal.location || '')
      setAppointmentTimezone(selected?.timezone || '')
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'We could not prepare this appointment request. Try again.')
    } finally {
      setBusy(false)
    }
  }

  const chooseCandidate = (candidate: ProviderCandidate) => {
    setSelectedSourceId(candidate.source_id)
    setProviderName(candidate.provider_name || '')
    setFacilityName(candidate.facility_name || '')
    setProviderLocation(candidate.location || '')
    setAppointmentTimezone(candidate.timezone || '')
  }

  const openBookingDestination = () => {
    setError('')
    const destination = bookingDestination.trim()
    if (!destination) {
      setError('Add the provider’s booking website, phone number or scheduling email first.')
      return
    }
    const url = safeBookingUrl(destination)
    if (url) {
      window.open(url, '_blank', 'noopener,noreferrer')
      setMessage('Provider contact opened. Complete the booking with them, then return here.')
      return
    }
    if (/^[+0-9().\-\s]{7,}$/.test(destination)) {
      window.location.href = 'tel:' + destination.replace(/[^+0-9]/g, '')
      setMessage('Your phone app was opened. Contact the provider, then return here.')
      return
    }
    if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(destination)) {
      window.location.href = 'mailto:' + destination
      setMessage('Your email app was opened. Contact the provider, then return here.')
      return
    }
    setError('Enter a complete website address, phone number or email address.')
  }

  const saveAppointmentPlan = async () => {
    setBusy(true)
    setError('')
    setMessage('')
    try {
      const session = await ensureAnonymousSession()
      const body: Record<string, string> = {
        person_id: session.person.id,
        created_by_caregiver_id: session.caregiver.id,
        title: generated?.proposal.title || 'Care appointment',
        provider: providerName.trim(),
        healthcare_org: facilityName.trim(),
        location: providerLocation.trim(),
        booking_contact: bookingDestination.trim(),
        booking_instructions: bookingInstructions.trim(),
        status: 'date_unknown',
        time_precision: 'unknown',
        time_provenance: 'not_recorded',
        preparation_notes: generated?.proposal.purpose || requestText.trim(),
        idempotency_key: createIdempotencyKey,
      }
      if (providerLocation.trim()) body.location_provenance = 'caregiver_selected_or_confirmed_provider'
      const appointment = await postJSON('/appointments', body) as SavedAppointment
      setSaved(appointment)
      window.dispatchEvent(new Event('careRecordUpdated'))
      setMessage('Appointment plan saved as Not Booked. Contact the provider yourself; SolenOS has not requested or booked it.')
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'We could not save this appointment plan. Try again with the same request.')
    } finally {
      setBusy(false)
    }
  }

  const markBookingRequested = async () => {
    if (!saved) return
    setBusy(true)
    setError('')
    setMessage('')
    try {
      const result = await patchJSON('/appointments/' + encodeURIComponent(saved.id) + '/booking-status', {
        expected_revision: saved.revision,
        status: 'booking_requested',
        change_reason: 'Caregiver recorded that they contacted the provider and requested an appointment.',
      }) as { revision?: number; booking_status?: string }
      setSaved({ ...saved, revision: result.revision ?? saved.revision, booking_status: result.booking_status || 'booking_requested' })
      setMessage('Booking Requested recorded from your report. The provider has not yet confirmed the appointment.')
      window.dispatchEvent(new Event('careRecordUpdated'))
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The booking request could not be recorded. The existing appointment has not been changed.')
    } finally {
      setBusy(false)
    }
  }

  const saveConfirmedAppointment = async () => {
    if (!confirmedByProvider) {
      setError('Only record this as an appointment after the provider has confirmed the booking.')
      return
    }
    if (!providerName.trim() && !facilityName.trim()) {
      setError('Enter the professional or facility that confirmed the appointment.')
      return
    }
    if (!appointmentDate) {
      setError('A provider-confirmed appointment needs the date the provider gave you. If the date is still unknown, do not mark it confirmed.')
      return
    }
    if (!confirmationNote.trim() || confirmationNote.trim().length < 5) {
      setError('Briefly record what the provider confirmed before saving this booking.')
      return
    }
    if (appointmentTime && !appointmentTimezone.trim()) {
      setError('Enter the clinic’s IANA time zone before saving an exact appointment time.')
      return
    }
    setBusy(true)
    setError('')
    setMessage('')
    let appointmentWasCreated = Boolean(saved)
    try {
      const session = await ensureAnonymousSession()
      let appointment = saved
      if (!appointment) {
        const body: Record<string, string> = {
          person_id: session.person.id,
          created_by_caregiver_id: session.caregiver.id,
          title: generated?.proposal.title || 'Care appointment',
          provider: providerName.trim(),
          healthcare_org: facilityName.trim(),
          location: providerLocation.trim(),
          booking_contact: bookingDestination.trim(),
          booking_instructions: bookingInstructions.trim(),
          idempotency_key: createIdempotencyKey,
          status: 'scheduled',
          time_precision: appointmentTime ? 'exact' : 'date_only',
          time_provenance: 'caregiver_reported_provider_confirmation',
          preparation_notes: generated?.proposal.purpose || requestText.trim(),
        }
        if (providerLocation.trim()) body.location_provenance = 'caregiver_selected_or_confirmed_provider'
        if (appointmentTime) {
          body.scheduled_at_local = appointmentDate + 'T' + appointmentTime + ':00'
          body.scheduled_at_timezone = appointmentTimezone.trim()
        } else {
          body.scheduled_date = appointmentDate
        }
        appointment = await postJSON('/appointments', body) as SavedAppointment
        appointmentWasCreated = true
        // Preserve the created appointment ID before the separate confirmation
        // request. If confirmation fails, retry this step instead of creating a duplicate.
        setSaved(appointment)
      }

      const confirmationPayload: Record<string, string | number> = {
        expected_revision: appointment.revision,
        status: 'confirmed',
        confirmation_method: confirmationMethod,
        confirmation_note: confirmationNote.trim(),
        change_reason: 'Caregiver recorded the provider confirmation.',
      }
      if (appointmentTime) {
        confirmationPayload.scheduled_at_local = appointmentDate + 'T' + appointmentTime + ':00'
        confirmationPayload.scheduled_at_timezone = appointmentTimezone.trim()
      } else {
        confirmationPayload.scheduled_date = appointmentDate
      }
      const confirmation = await patchJSON('/appointments/' + encodeURIComponent(appointment.id) + '/booking-status', confirmationPayload) as { revision?: number; booking_status?: string }
      setSaved({ ...appointment, revision: confirmation.revision ?? appointment.revision, booking_status: confirmation.booking_status || 'confirmed' })
      setReviewing(false)
      setMessage('Saved as Confirmed based on your report that the provider confirmed the booking. SolenOS did not contact or verify the provider.')
      window.dispatchEvent(new Event('careRecordUpdated'))
    } catch (cause) {
      setError(appointmentWasCreated
        ? 'The appointment details are saved, but the booking confirmation was not recorded. It remains unconfirmed in SolenOS. Retry this confirmation; do not create another appointment.'
        : cause instanceof Error
          ? cause.message
          : 'We could not save the appointment. Your information has not been recorded.')
    } finally {
      setBusy(false)
    }
  }

  const selectedCandidate = generated?.provider_resolution.candidates.find(item => item.source_id === selectedSourceId)
  const displayProvider = selectedCandidate
    ? [selectedCandidate.provider_name, selectedCandidate.facility_name].filter(Boolean).join(' · ')
    : [providerName, facilityName].filter(Boolean).join(' · ')

  return (
    <section className={styles.guidedAppointmentRequest} aria-labelledby="appointment-request-title">
      <div className={styles.guidedAppointmentHeader}>
        <div>
          <p className={styles.guidedAppointmentEyebrow}>APPOINTMENTS</p>
          <h2 id="appointment-request-title">Arrange an appointment</h2>
          <p>Prepare a suggestion from the care update. Nothing is booked until the provider confirms it.</p>
        </div>
      </div>

      {!generated && (
        <div className={styles.guidedAppointmentFields}>
          <label htmlFor="appointment-request-text">What appointment does the family need?</label>
          <textarea
            id="appointment-request-text"
            value={requestText}
            onChange={event => setRequestText(event.target.value)}
            rows={3}
            maxLength={4000}
            placeholder="For example: Please arrange a neurology appointment for my mother."
          />
          <button type="button" onClick={() => void generateProposal()} disabled={busy || requestText.trim().length < 2}>
            {busy ? 'Preparing…' : 'Prepare appointment suggestion'}
          </button>
        </div>
      )}

      {generated && !reviewing && !saved && (
        <section className={styles.suggestionSection} aria-labelledby="suggested-appointments-title" aria-live="polite">
          <div className={styles.sectionHeading}>
            <h3 id="suggested-appointments-title">Suggested appointments</h3>
            <span className={styles.reviewStatus}>Needs your review</span>
          </div>
          <article className={styles.suggestionCard}>
            <div className={styles.suggestionTopline}>APPOINTMENT SUGGESTION</div>
            <h3>{generated.proposal.title}</h3>
            <p className={styles.suggestionMeta}>For {personName.trim() || 'the person receiving care'} · Suggested from your care update</p>
            <div className={styles.suggestionReason}>
              <h4>Why this appointment?</h4>
              <p>{generated.proposal.purpose || 'This appointment was suggested from the care update you provided. Review the reason and details before contacting a provider.'}</p>
            </div>
            <div className={styles.suggestionFacts}>
              <div><span>Provider</span><strong>{displayProvider || 'Choose a provider or enter a preferred clinic'}</strong>{selectedCandidate?.location && <small>{selectedCandidate.location}</small>}</div>
              <div><span>Appointment date</span><strong>Not booked</strong><small>No date or time has been confirmed.</small></div>
            </div>
            <div className={styles.suggestionNextStep}>
              <span>Next step</span>
              <p>{displayProvider ? 'Review the saved provider details and contact them to arrange the appointment.' : 'Choose a neurologist or enter a preferred clinic, then contact them to arrange the appointment.'}</p>
            </div>
            <div className={styles.suggestionActions}>
              <button type="button" onClick={() => { setReviewing(true); setError(''); setMessage('') }}>Review appointment</button>
              <button type="button" className={styles.textAction} onClick={() => { setGenerated(null); setReviewing(false); setError(''); setMessage('') }}>Not now</button>
            </div>
            <p className={styles.suggestionFootnote}>This is a suggestion, not a live appointment or confirmed booking. Provider availability has not been checked.</p>
          </article>
        </section>
      )}

      {generated && reviewing && (
        <section className={styles.reviewScreen} aria-labelledby="review-appointment-title">
          <button type="button" className={styles.backAction} onClick={() => { setReviewing(false); setError(''); setMessage('') }}>← Back to suggestion</button>
          <div>
            <p className={styles.guidedAppointmentEyebrow}>REVIEW SUGGESTION</p>
            <h3 id="review-appointment-title">{generated.proposal.title}</h3>
            <p className={styles.reviewIntro}>Check the provider details, then contact them directly. SolenOS will not send care details or book the appointment for you.</p>
            {generated.proposal.purpose && <div className={styles.reviewReason}><strong>Reason for the suggestion</strong><p>{generated.proposal.purpose}</p></div>}
          </div>

          {generated.provider_resolution.candidates.length > 0 && (
            <fieldset className={styles.providerChoices}>
              <legend>Previously saved providers</legend>
              {generated.provider_resolution.candidates.map(candidate => (
                <label key={candidate.source_id}>
                  <input type="radio" name="appointment-provider-candidate" checked={selectedSourceId === candidate.source_id} onChange={() => chooseCandidate(candidate)} />
                  <span><strong>{candidate.provider_name || candidate.facility_name || 'Saved provider'}</strong>
                    {candidate.provider_name && candidate.facility_name && <small>{candidate.facility_name}</small>}
                    {candidate.location && <small>{candidate.location}</small>}
                    {candidate.prior_appointment_title && <small>Previously recorded: {candidate.prior_appointment_title}</small>}
                  </span>
                </label>
              ))}
            </fieldset>
          )}

          <div className={styles.reviewFields}>
            <h4>Provider and contact</h4>
            <label htmlFor="appointment-provider-name">Professional or clinician</label>
            <input id="appointment-provider-name" value={providerName} onChange={event => { setProviderName(event.target.value); setSelectedSourceId('') }} placeholder="Choose or enter a provider" />
            <label htmlFor="appointment-facility-name">Clinic or facility</label>
            <input id="appointment-facility-name" value={facilityName} onChange={event => { setFacilityName(event.target.value); setSelectedSourceId('') }} placeholder="Preferred clinic or facility" />
            <label htmlFor="appointment-provider-location">Address or attendance location</label>
            <input id="appointment-provider-location" value={providerLocation} onChange={event => setProviderLocation(event.target.value)} placeholder="Only if known" />
            <label htmlFor="appointment-booking-destination">Provider website, phone number or scheduling email</label>
            <input id="appointment-booking-destination" value={bookingDestination} onChange={event => setBookingDestination(event.target.value)} placeholder="Enter contact details supplied by the family" disabled={busy || Boolean(saved)} />
            <label htmlFor="appointment-booking-instructions">Booking instructions</label>
            <textarea id="appointment-booking-instructions" value={bookingInstructions} onChange={event => setBookingInstructions(event.target.value)} placeholder="For example: ask for the neurology referral desk; have the referral letter ready." rows={3} disabled={busy || Boolean(saved)} />
            <p className={styles.contactBoundary}>Contact details and instructions are caregiver-supplied. SolenOS has not verified them.</p>{saved && <p className={styles.contactBoundary}>These contact details and instructions are saved with this appointment plan.</p>}
            <button type="button" className={styles.primaryAction} onClick={openBookingDestination} disabled={busy || !saved || !bookingDestination.trim()}>Open provider contact</button>
            {!saved && <button type="button" className={styles.primaryAction} onClick={() => void saveAppointmentPlan()} disabled={busy}>
              {busy ? 'Saving…' : 'Save appointment plan · Not Booked'}
            </button>}
            {saved && saved.booking_status === 'not_booked' && <button type="button" className={styles.primaryAction} onClick={() => void markBookingRequested()} disabled={busy}>
              {busy ? 'Saving…' : 'Record that you requested the appointment'}
            </button>}
            {saved && saved.booking_status === 'booking_requested' && <p className={styles.contactBoundary}>Booking Requested · waiting for provider confirmation.</p>}
            <div className={styles.bookingPrompt}>
              <strong>What to ask when booking</strong>
              <p>Ask whether the provider can arrange this appointment, what dates are available, whether a referral or records are needed, and how the visit will take place.</p>
            </div>
          </div>

          <details className={styles.confirmationDetails}>
            <summary>Already received confirmation from the provider?</summary>
            <div className={styles.confirmationFields}>
              <p>Only save this appointment after the provider has accepted the booking. Opening a website or sending a message is not confirmation.</p>
              <label className={styles.confirmationCheck}><input type="checkbox" checked={confirmedByProvider} onChange={event => setConfirmedByProvider(event.target.checked)} /> The provider confirmed this appointment.</label>
              <label htmlFor="appointment-confirmed-date">Appointment date</label>
              <input id="appointment-confirmed-date" type="date" value={appointmentDate} onChange={event => setAppointmentDate(event.target.value)} required />
              <label htmlFor="appointment-confirmation-method">How did the provider confirm?</label>
              <select id="appointment-confirmation-method" value={confirmationMethod} onChange={event => setConfirmationMethod(event.target.value as typeof confirmationMethod)}>
                <option value="phone">Phone call</option>
                <option value="provider_portal">Provider portal</option>
                <option value="provider_email">Email from provider</option>
                <option value="in_person">In person</option>
                <option value="other">Other</option>
              </select>
              <label htmlFor="appointment-confirmation-note">What did the provider confirm?</label>
              <textarea id="appointment-confirmation-note" value={confirmationNote} onChange={event => setConfirmationNote(event.target.value)} placeholder="Briefly record the confirmation you received." rows={3} required />
              <label htmlFor="appointment-confirmed-time">Appointment time (optional)</label>
              <input id="appointment-confirmed-time" type="time" value={appointmentTime} onChange={event => setAppointmentTime(event.target.value)} />
              {appointmentTime && <>
                <label htmlFor="appointment-confirmed-timezone">Provider’s time zone (IANA)</label>
                <input id="appointment-confirmed-timezone" value={appointmentTimezone} onChange={event => setAppointmentTimezone(event.target.value)} placeholder="For example, America/Chicago" />
              </>}
              <button type="button" className={styles.primaryAction} onClick={() => void saveConfirmedAppointment()} disabled={busy || !confirmedByProvider || !appointmentDate || !confirmationNote.trim() || (!providerName.trim() && !facilityName.trim())}>
                {busy ? 'Saving…' : 'Save confirmed appointment'}
              </button>
            </div>
          </details>
        </section>
      )}

      {saved && (
        <div className={styles.savedConfirmation} role="status">
          <strong>Appointment added to your appointments</strong>
          <p>{saved.title || generated?.proposal.title || 'Appointment'} · {saved.booking_status === 'confirmed' ? 'Confirmed based on your report of provider confirmation.' : 'Appointment details saved; provider confirmation is not yet recorded.'}</p>
          <p>The date or time will remain marked as unknown if the provider did not supply it.</p>
        </div>
      )}
      {error && <p className={styles.guidedAppointmentError} role="alert">{error}</p>}
      {message && <p className={styles.guidedAppointmentMessage} role="status">{message}</p>}
    </section>
  )
}
