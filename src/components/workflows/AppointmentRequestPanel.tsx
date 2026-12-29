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
  const [generated, setGenerated] = useState<GeneratedProposal | null>(null)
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
    setConfirmedByProvider(false)
    setAppointmentDate('')
    setAppointmentTime('')
    setAppointmentTimezone('')
    try {
      await ensureAnonymousSession()
      const result = await postJSON('/appointment-proposals/generate', {
        request_text: requestText.trim(),
      }) as GeneratedProposal
      setGenerated(result)
      const suggestedProvider = result.proposal.provider_name || ''
      setProviderName(suggestedProvider)
      setProviderLocation(result.proposal.location || '')
      const selectedId = result.provider_resolution.selected_candidate_source_id || ''
      setSelectedSourceId(selectedId)
      const selected = result.provider_resolution.candidates.find(item => item.source_id === selectedId)
      if (selected) {
        setProviderName(selected.provider_name || '')
        setFacilityName(selected.facility_name || '')
        setProviderLocation(selected.location || '')
        setAppointmentTimezone(selected.timezone || '')
      }
      setMessage(result.provider_resolution.candidates.length
        ? 'I found provider information already saved in this care record. Choose the right provider before continuing.'
        : 'No provider is saved in this care record. Enter the clinic or professional the family wants to contact.')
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
      setMessage('The provider’s website was opened. Complete the booking with the provider, then return here to record its confirmation.')
      return
    }
    if (/^[+0-9().\-\s]{7,}$/.test(destination)) {
      window.location.href = 'tel:' + destination.replace(/[^+0-9]/g, '')
      setMessage('Your phone app was opened. Contact the provider, then return here to record the outcome.')
      return
    }
    if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(destination)) {
      window.location.href = 'mailto:' + destination
      setMessage('Your email app was opened. Send the request to the provider, then return here to record the outcome.')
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
      if (appointmentTimezone.trim()) body.scheduled_at_timezone = appointmentTimezone.trim()
      if (appointmentDate && appointmentTime) {
        body.scheduled_at_local = appointmentDate + 'T' + appointmentTime + ':00'
        body.scheduled_at_timezone = appointmentTimezone.trim()
      } else if (appointmentDate) {
        body.scheduled_date = appointmentDate
      }
      const result = await postJSON('/appointments', body) as SavedAppointment
      setSaved(result)
      setMessage('The appointment details have been saved to the Care Record as caregiver-reported provider confirmation. SolenOS did not book the appointment.')
      window.dispatchEvent(new Event('careRecordUpdated'))
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'We could not save the confirmed appointment. Your information has not been recorded.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className={styles.guidedAppointmentRequest} aria-labelledby="appointment-request-title">
      <div className={styles.guidedAppointmentHeader}>
        <div>
          <p className={styles.guidedAppointmentEyebrow}>ARRANGE AN APPOINTMENT</p>
          <h2 id="appointment-request-title">Start an appointment request</h2>
          <p>Describe what the family needs. SolenOS checks provider details already saved in this Care Record. It will not invent a clinic or claim a booking has been made.</p>
        </div>
      </div>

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
          {busy ? 'Preparing…' : 'Prepare appointment request'}
        </button>
      </div>

      {generated && (
        <div className={styles.guidedAppointmentResult} aria-live="polite">
          <h3>{generated.proposal.title}</h3>
          {generated.proposal.purpose && <p>{generated.proposal.purpose}</p>}
          <p className={styles.guidedAppointmentBoundary}>This is a proposal, not a booking. Provider availability has not been checked.</p>

          {generated.provider_resolution.candidates.length > 0 && (
            <fieldset className={styles.guidedAppointmentCandidates}>
              <legend>Provider details already saved in this Care Record</legend>
              {generated.provider_resolution.candidates.map(candidate => (
                <label key={candidate.source_id}>
                  <input
                    type="radio"
                    name="appointment-provider-candidate"
                    checked={selectedSourceId === candidate.source_id}
                    onChange={() => chooseCandidate(candidate)}
                  />
                  <span>
                    <strong>{candidate.provider_name || candidate.facility_name || 'Saved provider'}</strong>
                    {candidate.provider_name && candidate.facility_name && <small>{candidate.facility_name}</small>}
                    {candidate.location && <small>{candidate.location}</small>}
                    {candidate.prior_appointment_title && <small>Previously recorded: {candidate.prior_appointment_title}</small>}
                    {candidate.specialties?.length ? <small>{candidate.specialties.join(', ')}</small> : null}
                  </span>
                </label>
              ))}
            </fieldset>
          )}

          <div className={styles.guidedAppointmentFields}>
            <label htmlFor="appointment-provider-name">Professional or clinician</label>
            <input id="appointment-provider-name" value={providerName} onChange={event => { setProviderName(event.target.value); setSelectedSourceId('') }} placeholder="Name, if known" />
            <label htmlFor="appointment-facility-name">Hospital, clinic or service</label>
            <input id="appointment-facility-name" value={facilityName} onChange={event => { setFacilityName(event.target.value); setSelectedSourceId('') }} placeholder="Provider or facility name" />
            <label htmlFor="appointment-provider-location">Address or location</label>
            <input id="appointment-provider-location" value={providerLocation} onChange={event => setProviderLocation(event.target.value)} placeholder="Address, city or virtual" />
            <label htmlFor="appointment-booking-destination">Booking website, phone number or scheduling email</label>
            <input id="appointment-booking-destination" value={bookingDestination} onChange={event => setBookingDestination(event.target.value)} placeholder="Enter a provider contact or booking destination" />
            <p>Confirm this contact belongs to the chosen provider before using it. SolenOS does not verify the destination or send care details automatically.</p>
            <button type="button" onClick={openBookingDestination} disabled={busy}>Open provider contact</button>
          </div>

          <div className={styles.guidedAppointmentConfirmation}>
            <h4>After the provider responds</h4>
            <p>Only use this section after the provider has actually accepted the booking. A website opening or message being sent is not confirmation.</p>
            <label className={styles.guidedAppointmentCheck}>
              <input type="checkbox" checked={confirmedByProvider} onChange={event => setConfirmedByProvider(event.target.checked)} />
              <span>The provider confirmed this appointment.</span>
            </label>
            <label htmlFor="appointment-confirmed-date">Appointment date (leave blank if the provider confirmed a booking but did not give a date)</label>
            <input id="appointment-confirmed-date" type="date" value={appointmentDate} onChange={event => setAppointmentDate(event.target.value)} />
            <label htmlFor="appointment-confirmed-time">Appointment time (optional)</label>
            <input id="appointment-confirmed-time" type="time" value={appointmentTime} onChange={event => setAppointmentTime(event.target.value)} />
            {appointmentTime && (
              <>
                <label htmlFor="appointment-confirmed-timezone">Clinic or appointment time zone (IANA)</label>
                <input id="appointment-confirmed-timezone" value={appointmentTimezone} onChange={event => setAppointmentTimezone(event.target.value)} placeholder="For example, America/Chicago" />
              </>
            )}
            <button type="button" onClick={() => void saveConfirmedAppointment()} disabled={busy || !confirmedByProvider || (!providerName.trim() && !facilityName.trim())}>
              {busy ? 'Saving…' : 'Save confirmed appointment to Care Record'}
            </button>
          </div>
        </div>
      )}

      {error && <p className={styles.guidedAppointmentError} role="alert">{error}</p>}
      {message && <p className={styles.guidedAppointmentMessage} role="status">{message}</p>}
      {saved && <p className={styles.guidedAppointmentSaved}>Saved appointment: {saved.title || generated?.proposal.title || 'Appointment'}.</p>}


    </section>
  )
}
