import type { Metadata } from "next";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import Link from "next/link";
import LandingStartLink from "@/components/public/LandingStartLink";
import { PublicShell } from "@/components/public/PublicShell";
import "./landing.css";

export const metadata: Metadata = {
  title: "SolenOS — The care journey, remembered.",
  description:
    "SolenOS helps family caregivers keep important care details together over time.",
};

const start = "/workspace?enter=1";

const careSteps = [
  {
    number: "01",
    title: "Write down what happened",
    body: "Add a change, a concern or something you want to remember. Use your own words.",
  },
  {
    number: "02",
    title: "Keep care documents together",
    body: "Keep important care papers and appointment notes close to the care history.",
  },
  {
    number: "03",
    title: "Keep the details clear",
    body: "Show who shared each detail and what still needs to be checked.",
  },
  {
    number: "04",
    title: "Look back at earlier events",
    body: "Return to past notes and see what has changed over time.",
  },
  {
    number: "05",
    title: "Find information again",
    body: "Ask the Care Assistant about details saved in the care record. It should say when an answer is not there.",
  },
  {
    number: "06",
    title: "Keep track of what happens next",
    body: "Keep decisions, later events and questions that still need an answer together.",
  },
];

const burdenItems = [
  "What happened yesterday.",
  "What the doctor said last month.",
  "When a change first began.",
  "Who noticed it.",
  "What the family decided.",
  "What still needs an answer.",
];

const scenarioSteps = [
  {
    number: "MONDAY",
    title: "A change is noticed",
    body: "A daughter writes that her mother seemed less steady while walking.",
  },
  {
    number: "WEDNESDAY",
    title: "A family member adds a report",
    body: "Her brother says their mother nearly lost her balance while getting up from a chair.",
  },
  {
    number: "FRIDAY",
    title: "The family looks back",
    body: "Before an appointment, they want to check when each event happened, who reported it and what is still unclear.",
  },
];

const appointmentQuestions = [
  "What has changed since the last visit?",
  "When did it begin?",
  "What did each person notice?",
  "What questions still need an answer?",
];

export default async function LandingPage({ searchParams }: { searchParams: Promise<{ enter?: string | string[] }> }) {
  const params = await searchParams;
  const launchedIntoApp = params.enter === "1";
  const landingCompleted = (await cookies()).get("solenos_landing_completed")?.value === "1";
  if (launchedIntoApp || landingCompleted) redirect("/workspace?enter=1");

  return (
    <PublicShell activeHref="/" hideNavLinks>
      <div className="editorial-landing">
        <section className="el-hero">
          <div className="el-hero-copy">
            <p className="el-kicker">A CARE RECORD FOR FAMILY CAREGIVERS</p>
            <h1>When care changes, the details matter.</h1>
            <p>
              SolenOS helps families caring for an older loved one keep
              important care details together: daily notes, conversations,
              documents and decisions.
            </p>
            <p>
              So when something changes, the family has a history to look back
              on.
            </p>
            <LandingStartLink href={start} className="el-button">
              Start your Care Record <span aria-hidden="true">↗</span>
            </LandingStartLink>
            <p className="el-early-note">
              Early access for family caregivers.
            </p>
          </div>
          <div
            className="el-hero-photo"
            role="img"
            aria-label="A daughter sharing a quiet moment with her elderly mother"
          >
            <div className="el-photo-caption">Care is made of moments.</div>
          </div>
        </section>

        <section className="el-burden">
          <div className="el-burden-copy">
            <p className="el-kicker">THE PART NO ONE SEES</p>
            <h2>You should not have to remember everything about someone's care.</h2>
            <p className="el-italic">
              The hard part is remembering how all the details fit together.
            </p>
            <p>
              A change happens on Monday. A doctor says something on
              Wednesday. A family member notices something else over the
              weekend. Weeks later, you may need to remember it all.
            </p>
            <div className="el-two-lists">
              <ul>
                {burdenItems.slice(0, 3).map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
              <ul>
                {burdenItems.slice(3).map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            </div>
            <p className="el-burden-close">
              Caring for someone is already hard.
              <br />
              <strong>Keeping the details together should be easier.</strong>
            </p>
          </div>
          <div
            className="el-burden-photo"
            role="img"
            aria-label="Family members sitting together and talking"
          />
        </section>

        <section className="el-how" id="what-solenos-helps">
          <div className="el-how-heading">
            <p className="el-kicker">HOW SOLENOS HELPS</p>
            <h2>One place to keep the care history together.</h2>
            <p>
              SolenOS is being built to help families keep daily notes,
              documents, changes and decisions in one care record.
            </p>
          </div>
          <div className="el-how-grid">
            {careSteps.map((step) => (
              <article className="el-how-card" key={step.number}>
                <span className="el-how-number">{step.number}</span>
                <h3>{step.title}</h3>
                <p>{step.body}</p>
              </article>
            ))}
          </div>
          <div
            className="el-how-photo"
            role="img"
            aria-label="An older couple reviewing important papers together at home"
          />
          <p className="el-how-caption">
            Important details should not get lost as care goes on.
          </p>
        </section>

        <section className="el-truth">
          <p className="el-kicker">HONEST ABOUT THE DETAILS</p>
          <h2>A care record should be clear about what is known.</h2>
          <p className="el-truth-intro">
            Not every report is confirmed. Some details are unclear. Some
            questions have no answer yet. SolenOS is being built to keep these
            differences clear.
          </p>
          <div className="el-truth-grid">
            <article>
              <h3>Recorded</h3>
              <p>A detail someone has added to the care record.</p>
            </article>
            <article>
              <h3>Reported</h3>
              <p>Something a person says they saw or heard.</p>
            </article>
            <article>
              <h3>Unclear</h3>
              <p>A detail that still needs to be checked.</p>
            </article>
            <article>
              <h3>Needs follow-up</h3>
              <p>A question or task that is not yet settled.</p>
            </article>
          </div>
          <p className="el-truth-close">
            SolenOS should not fill missing details with guesses.
          </p>
          <p className="el-disclaimer">
            SolenOS does not diagnose or prescribe treatment. It does not
            replace a doctor or other healthcare worker.
          </p>
        </section>

        <section className="el-how" aria-labelledby="care-example-title">
          <div className="el-how-heading">
            <p className="el-kicker">A FAMILY CARE EXAMPLE</p>
            <h2 id="care-example-title">A small change today can matter later.</h2>
            <p>
              Imagine a daughter helping to care for her mother, who has
              dementia. These are the kinds of details a family may need to
              remember.
            </p>
          </div>
          <div className="el-how-grid">
            {scenarioSteps.map((step) => (
              <article className="el-how-card" key={step.number}>
                <span className="el-how-number">{step.number}</span>
                <h3>{step.title}</h3>
                <p>{step.body}</p>
              </article>
            ))}
          </div>
          <p className="el-truth-close">
            The reports should stay separate and show who shared them. They
            should not be turned into a medical conclusion. The family can
            discuss them with a healthcare worker.
          </p>
          <p className="el-disclaimer">
            This is an example, not a claim that every part of this process is
            available in the current early-access product.
          </p>
        </section>

        <section className="el-handoff">
          <div className="el-handoff-copy">
            <p className="el-kicker">CARE IS SHARED</p>
            <h2>When care is shared, important details should not get lost.</h2>
            <p>
              One family member goes to an appointment. Another helps over the
              weekend. Someone else notices a change at home.
            </p>
            <p className="el-green">
              SolenOS is being built to help families keep the care history
              together, so people can look back at the information that has
              been recorded.
            </p>
          </div>
          <div className="el-process" aria-label="Care events over time">
            {["Moment", "Change", "Decision", "Outcome", "Next step"].map(
              (label, index) => (
                <div className="el-process-step" key={label}>
                  <span>{["◷", "↔", "✓", "♡", "→"][index]}</span>
                  <small>{label}</small>
                </div>
              ),
            )}
          </div>
        </section>

        <section className="el-appointments">
          <div
            className="el-appointment-photo"
            role="img"
            aria-label="A caregiver preparing notes before an appointment"
          />
          <div className="el-appointment-copy">
            <p className="el-kicker">BEFORE AN APPOINTMENT</p>
            <h2>Bring the details and questions you want to discuss.</h2>
            <p>
              It can be hard to remember everything during an appointment.
              Looking back at the care history may help you prepare.
            </p>
            <ul>
              {appointmentQuestions.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
          </div>
          <div className="el-dementia-copy">
            <p className="el-kicker">WHERE WE STARTED</p>
            <h2>Starting with the needs of families affected by dementia.</h2>
            <p>
              Dementia can bring changes, hard choices and care shared across
              a family. This is where SolenOS started.
            </p>
          </div>
          <div className="el-dementia-note">
            <p>
              The need goes beyond dementia. Every family caring for someone
              over time can need a clear record of what has happened.
            </p>
          </div>
        </section>

        <section className="el-companion">
          <div
            className="el-trust-photo"
            role="img"
            aria-label="A caregiver and older family member looking at a phone together"
          />
          <div className="el-companion-copy">
            <p className="el-kicker">THE CARE ASSISTANT</p>
            <h2>Help should come from the care record, not from guesses.</h2>
            <p>
              The SolenOS Care Assistant is being built to help families find
              and understand details they have saved in the care record.
            </p>
            <p>
              If the record does not have an answer, it should say so. It is
              not a doctor and does not replace medical advice.
            </p>
          </div>
          <div className="el-companion-principle">
            <h2>An honest answer is better than a made-up one.</h2>
            <p>
              SolenOS helps organise care information. It does not diagnose or
              prescribe treatment.
            </p>
          </div>
        </section>

        <section className="el-early-access">
          <p className="el-kicker">EARLY ACCESS</p>
          <h2>Help us build something that works for family caregivers.</h2>
          <p>
            We are testing SolenOS and learning from families. Some parts are
            still being built. We want to hear what helps, what is confusing
            and what needs to change.
          </p>
          <LandingStartLink href={start} className="el-button">
            Start your Care Record <span aria-hidden="true">↗</span>
          </LandingStartLink>
        </section>

        <section className="el-final-cta">
          <div className="el-leaves el-leaves-left" aria-hidden="true">❧</div>
          <div className="el-final-copy">
            <h2>The care journey, remembered.</h2>
            <p className="el-italic">
              Start with what you know. Add to the story when you are ready.
            </p>
            <LandingStartLink href={start} className="el-button">
              Start your Care Record <span aria-hidden="true">↗</span>
            </LandingStartLink>
            <p className="el-tagline">One care record for family caregivers.</p>
          </div>
          <aside>
            <strong>David Abuchi</strong>
            <br />
            Founder &amp; CEO
            <br />
            <Link href="/our-story">Read our story →</Link>
            <Link
              href="https://www.linkedin.com/in/david-abuchi-43a624407"
              target="_blank"
              rel="noopener noreferrer"
              aria-label="David Abuchi on LinkedIn"
              className="el-linkedin-link"
            >
              <span className="el-linkedin-mark" aria-hidden="true">in</span>
              <span>Connect on LinkedIn</span>
            </Link>
          </aside>
          <div className="el-leaves el-leaves-right" aria-hidden="true">❧</div>
        </section>

        <section className="el-more-links" aria-label="Explore SolenOS">
          <Link href="/how-it-works">How SolenOS works</Link>
          <Link href="/privacy">Privacy</Link>
        </section>
      </div>
    </PublicShell>
  );
}
