# SolenOS frontend release certification trigger

This file exists only to trigger exact-commit frontend verification. It does not authorize or perform a production deployment.

Required evidence includes the production build, frontend regression, backend/frontend route contract, LCR architecture, caregiver browser journeys, and non-publishing Netlify preview verification.

Production deployment remains disabled unless separately and explicitly approved through the protected release workflow.

Exact-commit certification refresh: run all required frontend gates for this revision and record the backend main SHA used by PostgreSQL-backed tests.