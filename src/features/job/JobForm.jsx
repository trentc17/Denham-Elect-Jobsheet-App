import Icon from '../../components/Icon';
import StepDetails from './StepDetails';
import StepChecks from './StepChecks';
import StepReview from './StepReview';
import { STEPS } from './steps';


export function StepNav({ step, setStep, done = [] }) {
  return (
    <nav className="stepper" aria-label="Job sheet steps">
      {STEPS.map((name, i) => (
        <button
          key={name}
          type="button"
          className={`step ${step === i ? 'is-active' : ''} ${done[i] ? 'is-done' : ''}`}
          aria-current={step === i ? 'step' : undefined}
          onClick={() => setStep(i)}
        >
          <span className="step-dot">{done[i] && step !== i ? <Icon name="check" size={14} strokeWidth={3} /> : i + 1}</span>
          <span className="step-name">{name}</span>
        </button>
      ))}
    </nav>
  );
}

/** The three-step job sheet, shared by electricians and administrators. */
export default function JobForm({ step, job, update, editable, errors, issues, onGoto, settings, onPreview, previewing, mode }) {
  if (step === 0) return <StepDetails job={job} update={update} editable={editable} errors={errors} />;
  if (step === 1) return <StepChecks job={job} update={update} editable={editable} />;
  return (
    <StepReview
      job={job} update={update} editable={editable} issues={issues} onGoto={onGoto}
      settings={settings} onPreview={onPreview} previewing={previewing} mode={mode}
    />
  );
}
