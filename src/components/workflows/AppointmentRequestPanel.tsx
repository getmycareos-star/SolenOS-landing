'use client'

import { useState } from 'react'
import { ensureAnonymousSession, postJSON } from '@/api/client'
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
type SavedAppointment = { id: string; title: string }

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
  const [appointmentDate, setAppointmentDate] = useState('')
  const [appointmentTime, setAppointmentTime] = useState('')
  const [appointmentTimezone, setAppointmentTimezone] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [saved, setSaved] = useState<SavedAppointment | null>(null)

  const generateProposal = async () => {
    setBusy(true)
    setError('')
    setMessage('')
    setGenerated(null)
    setSaved(null)
    setReviewing(false)
    setConfirmedByProvider(false)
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

  const saveConfirmedAppointment = async () => {
    if (!confirmedByProvider) {
      setError('Only record this as an appointment after the provider has confirmed the booking.')
      return
    }
    if (!providerName.trim() && !facilityName.trim()) {
      setError('Enter the professional or facility that confirmed the appointment.')
      return
    }
    if (appointmentTime && !appointmentDate) {
      setError('Choose the appointment date before adding a time.')
      return
    }
    if (appointmentTime && !appointmentTimezone.trim()) {
      setError('Enter the clinic’s IANA time zone before saving an exact appointment time.')
      return
    }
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
        status: appointmentDate ? 'scheduled' : 'date_unknown',
        time_precision: appointmentTime ? 'exact' : appointmentDate ? 'date_only' : 'unknown',
        time_provenance: appointmentDate ? 'caregiver_reported_provider_confirmation' : 'provider_confirmation_date_not_recorded',
        preparation_notes: generated?.proposal.purpose || requestText.trim(),
      }
      if (providerLocation.trim()) body.location_provenance = 'caregiver_selected_or_confirmed_provider'
      if (appointmentDate && appointmentTime) {
        body.scheduled_at_local = appointmentDate + 'T' + appointmentTime + ':00'
        body.scheduled_at_timezone = appointmentTimezone.trim()
      } else if (appointmentDate) {
        body.scheduled_date = appointmentDate
      }
      const result = await postJSON('/appointments', body) as SavedAppointment
      setSaved(result)
      setReviewing(false)
      setMessage('Saved to the Care Record as caregiver-reported provider confirmation. SolenOS did not book the appointment.')
      window.dispatchEvent(new Event('careRecordUpdated'))
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'We could not save the confirmed appointment. Your information has not been recorded.')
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
            <input id="appointment-booking-destination" value={bookingDestination} onChange={event => setBookingDestination(event.target.value)} placeholder="Enter contact details supplied by the family" />
            <p className={styles.contactBoundary}>Use a destination only if you know it belongs to this provider. SolenOS has not verified it.</p>
            <button type="button" className={styles.primaryAction} onClick={openBookingDestination} disabled={busy}>Open provider contact</button>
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
              <label htmlFor="appointment-confirmed-date">Appointment date (if provided)</label>
              <input id="appointment-confirmed-date" type="date" value={appointmentDate} onChange={event => setAppointmentDate(event.target.value)} />
              <label htmlFor="appointment-confirmed-time">Appointment time (optional)</label>
              <input id="appointment-confirmed-time" type="time" value={appointmentTime} onChange={event => setAppointmentTime(event.target.value)} />
              {appointmentTime && <>
                <label htmlFor="appointment-confirmed-timezone">Provider’s time zone (IANA)</label>
                <input id="appointment-confirmed-timezone" value={appointmentTimezone} onChange={event => setAppointmentTimezone(event.target.value)} placeholder="For example, America/Chicago" />
              </>}
              <button type="button" className={styles.primaryAction} onClick={() => void saveConfirmedAppointment()} disabled={busy || !confirmedByProvider || (!providerName.trim() && !facilityName.trim())}>
                {busy ? 'Saving…' : 'Save confirmed appointment'}
              </button>
            </div>
          </details>
        </section>
      )}

      {saved && (
        <div className={styles.savedConfirmation} role="status">
          <strong>Appointment added to your appointments</strong>
          <p>{saved.title || generated?.proposal.title || 'Appointment'} · Provider confirmation recorded as a caregiver report.</p>
          <p>The date or time will remain marked as unknown if the provider did not supply it.</p>
        </div>
      )}
      {error && <p className={styles.guidedAppointmentError} role="alert">{error}</p>}
      {message && <p className={styles.guidedAppointmentMessage} role="status">{message}</p>}
    </section>
  )
}
