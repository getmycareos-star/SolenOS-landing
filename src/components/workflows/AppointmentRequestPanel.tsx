'use client'

import { useMemo, useState } from 'react'
import { ensureAnonymousSession, postJSON } from '@/api/client'

type ProviderCandidate = {
  source_id: string
  provider_name?: string | null
  facility_name?: string | null
  location?: string | null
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
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [saved, setSaved] = useState<SavedAppointment | null>(null)

  const selectedCandidate = useMemo(
    () => generated?.provider_resolution.candidates.find(item => item.source_id === selectedSourceId) || null,
    [generated, selectedSourceId],
  )

  const generateProposal = async () => {
    setBusy(true)
    setError('')
    setMessage('')
    setGenerated(null)
    setSaved(null)
    setConfirmedByProvider(false)
    try {
      await ensureAnonymousSession()
      const result = await postJSON('/appointment-proposals/generate', {
        request_text: requestText.trim(),
      }) as GeneratedProposal
      setGenerated(result)
      const suggestedProvider = result.proposal.provider_name || ''
      setProviderName(suggestedProvider)
      setProviderLocation(result.proposal.location || '')
      if (result.provider_resolution.candidates.length === 1) {
        const only = result.provider_resolution.candidates[0]
        setSelectedSourceId(only.source_id)
        setProviderName(only.provider_name || '')
        setFacilityName(only.facility_name || '')
        setProviderLocation(only.location || '')
      } else {
        setSelectedSourceId('')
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
        time_precision: appointmentDate ? 'date_only' : 'unknown',
        location_provenance: 'caregiver_selected_or_confirmed_provider',
        time_provenance: appointmentDate ? 'caregiver_reported_provider_confirmation' : 'provider_confirmation_date_not_recorded',
        preparation_notes: generated?.proposal.purpose || requestText.trim(),
      }
      if (appointmentDate) body.scheduled_date = appointmentDate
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
    <section className="guided-appointment-request" aria-labelledby="appointment-request-title">
      <div className="guided-appointment-header">
        <div>
          <p className="guided-appointment-eyebrow">ARRANGE AN APPOINTMENT</p>
          <h2 id="appointment-request-title">Start an appointment request</h2>
          <p>Describe what the family needs. SolenOS checks provider details already saved in this Care Record. It will not invent a clinic or claim a booking has been made.</p>
        </div>
      </div>

      <div className="guided-appointment-fields">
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
        <div className="guided-appointment-result" aria-live="polite">
          <h3>{generated.proposal.title}</h3>
          {generated.proposal.purpose && <p>{generated.proposal.purpose}</p>}
          <p className="guided-appointment-boundary">This is a proposal, not a booking. Provider availability has not been checked.</p>

          {generated.provider_resolution.candidates.length > 0 && (
            <fieldset className="guided-appointment-candidates">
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
                    {candidate.specialties?.length ? <small>{candidate.specialties.join(', ')}</small> : null}
                  </span>
                </label>
              ))}
            </fieldset>
          )}

          <div className="guided-appointment-fields">
            <label htmlFor="appointment-provider-name">Professional or clinician</label>
            <input id="appointment-provider-name" value={providerName} onChange={event => { setProviderName(event.target.value); setSelectedSourceId('') }} placeholder="Name, if known" />
            <label htmlFor="appointment-facility-name">Hospital, clinic or service</label>
            <input id="appointment-facility-name" value={facilityName} onChange={event => { setFacilityName(event.target.value); setSelectedSourceId('') }} placeholder="Provider or facility name" />
            <label htmlFor="appointment-provider-location">Address or location</label>
            <input id="appointment-provider-location" value={providerLocation} onChange={event => setProviderLocation(event.target.value)} placeholder="Address, city or virtual" />
            <label htmlFor="appointment-booking-destination">Booking website, phone number or scheduling email</label>
            <input id="appointment-booking-destination" value={bookingDestination} onChange={event => setBookingDestination(event.target.value)} placeholder="Enter a provider contact or booking destination" />
            <button type="button" onClick={openBookingDestination} disabled={busy}>Open provider contact</button>
          </div>

          <div className="guided-appointment-confirmation">
            <h4>After the provider responds</h4>
            <p>Only use this section after the provider has actually accepted the booking. A website opening or message being sent is not confirmation.</p>
            <label className="guided-appointment-check">
              <input type="checkbox" checked={confirmedByProvider} onChange={event => setConfirmedByProvider(event.target.checked)} />
              <span>The provider confirmed this appointment.</span>
            </label>
            <label htmlFor="appointment-confirmed-date">Appointment date (leave blank if the provider confirmed a booking but did not give a date)</label>
            <input id="appointment-confirmed-date" type="date" value={appointmentDate} onChange={event => setAppointmentDate(event.target.value)} />
            <button type="button" onClick={() => void saveConfirmedAppointment()} disabled={busy || !confirmedByProvider || (!providerName.trim() && !facilityName.trim())}>
              {busy ? 'Saving…' : 'Save confirmed appointment to Care Record'}
            </button>
          </div>
        </div>
      )}

      {error && <p className="guided-appointment-error" role="alert">{error}</p>}
      {message && <p className="guided-appointment-message" role="status">{message}</p>}
      {saved && <p className="guided-appointment-saved">Saved appointment: {saved.title || generated?.proposal.title || 'Appointment'}.</p>}

      <style jsx>{`
        .guided-appointment-request { display:grid; gap:16px; padding:18px; border:1px solid var(--border, #dce5dc); border-radius:16px; background:var(--card, #fff); }
        .guided-appointment-eyebrow { margin:0 0 5px; color:var(--muted-foreground, #667466); font-size:10px; font-weight:800; letter-spacing:.12em; }
        .guided-appointment-header h2 { margin:0; font-size:19px; }
        .guided-appointment-header p:last-child { margin:7px 0 0; color:var(--muted-foreground, #667466); font-size:13px; line-height:1.55; }
        .guided-appointment-fields { display:grid; gap:9px; }
        .guided-appointment-fields label,.guided-appointment-confirmation label { font-size:12px; font-weight:700; }
        .guided-appointment-fields input,.guided-appointment-fields textarea,.guided-appointment-confirmation input[type=date] { width:100%; min-width:0; padding:10px 11px; border:1px solid var(--border, #dce5dc); border-radius:9px; background:var(--background, #fff); color:inherit; font:inherit; font-size:13px; }
        .guided-appointment-fields button,.guided-appointment-confirmation button { justify-self:start; min-height:40px; padding:9px 13px; border:1px solid var(--border, #cbd8ca); border-radius:9px; background:var(--primary, #e8f0e6); color:var(--primary-foreground, #203b27); font:inherit; font-size:12px; font-weight:750; cursor:pointer; }
        .guided-appointment-fields button:disabled,.guided-appointment-confirmation button:disabled { opacity:.55; cursor:not-allowed; }
        .guided-appointment-result { display:grid; gap:12px; padding-top:14px; border-top:1px solid var(--border, #e5e9e4); }
        .guided-appointment-result h3,.guided-appointment-confirmation h4 { margin:0; font-size:15px; }
        .guided-appointment-result p { margin:0; font-size:13px; line-height:1.55; }
        .guided-appointment-boundary { padding:10px; border-radius:9px; background:var(--muted, #f4f6f2); color:var(--muted-foreground, #5d6b5d); }
        .guided-appointment-candidates { display:grid; gap:8px; margin:0; padding:12px; border:1px solid var(--border, #dce5dc); border-radius:10px; }
        .guided-appointment-candidates legend { padding:0 5px; font-size:12px; font-weight:750; }
        .guided-appointment-candidates label { display:flex; align-items:flex-start; gap:9px; padding:8px; border:1px solid var(--border, #e5e9e4); border-radius:8px; cursor:pointer; }
        .guided-appointment-candidates label span { display:grid; gap:3px; font-size:12px; }
        .guided-appointment-candidates small { color:var(--muted-foreground, #667466); font-size:11px; }
        .guided-appointment-confirmation { display:grid; gap:10px; padding:13px; border:1px solid var(--border, #dce5dc); border-radius:11px; }
        .guided-appointment-confirmation p { color:var(--muted-foreground, #667466); font-size:12px; }
        .guided-appointment-check { display:flex; align-items:center; gap:8px; }
        .guided-appointment-error { margin:0; color:var(--destructive, #a22); font-size:12px; }
        .guided-appointment-message,.guided-appointment-saved { margin:0; color:var(--muted-foreground, #536653); font-size:12px; }
        @media(max-width:600px) { .guided-appointment-request { padding:14px; } .guided-appointment-fields button,.guided-appointment-confirmation button { width:100%; } }
      `}</style>
    </section>
  )
}
