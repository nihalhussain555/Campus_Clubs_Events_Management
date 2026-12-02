import React, { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Camera,
  Check,
  CheckCircle2,
  Eye,
  EyeOff,
  GraduationCap,
  HelpCircle,
  Lock,
  Mail,
  Phone,
  ShieldCheck,
  User
} from 'lucide-react';
import { authAPI } from '../services/api';
import {
  PASSWORD_REQUIREMENT_TEXT,
  passwordStrength
} from '../utils/passwordPolicy';
import {
  ACADEMIC_FIELDS,
  TERMS_REQUIREMENT_TEXT,
  emailFailure,
  nameFailure,
  phoneFailure,
  profilePicFailure,
  registerNumberFailure,
  securityAnswerFailure
} from '../utils/registrationPolicy';
import {
  MAX_UPLOAD_BYTES,
  downscaleImage,
  isSupportedImage
} from '../utils/imageUpload';
import PasswordRules from '../components/PasswordRules';
import PasswordStrength from '../components/PasswordStrength';
import Toast from '../components/Toast';

const STEPS = [
  { id: 'personal', title: 'Personal', caption: 'Who you are', icon: User },
  {
    id: 'academic',
    title: 'Academic',
    caption: 'Your programme',
    icon: GraduationCap
  },
  {
    id: 'account',
    title: 'Account & security',
    caption: 'Lock it down',
    icon: ShieldCheck
  }
];

const GENDERS = ['Male', 'Female', 'Other', 'Prefer not to say'];

const EMPTY_FORM = {
  name: '',
  email: '',
  phone: '',
  gender: '',
  profilePic: '',
  studentId: '',
  department: '',
  course: '',
  year: '',
  section: '',
  password: '',
  confirmPassword: '',
  securityQuestion: '',
  securityAnswer: '',
  termsAccepted: false
};

// Which step owns which input, so a rejection from the server marks the field
// and returns the wizard to the step that holds it.
const FIELD_STEP = {
  name: 0,
  email: 0,
  phone: 0,
  gender: 0,
  profilePic: 0,
  studentId: 1,
  department: 1,
  course: 1,
  year: 1,
  section: 1,
  password: 2,
  confirmPassword: 2,
  securityQuestion: 2,
  securityAnswer: 2,
  termsAccepted: 2
};

// A refresh in the middle of a three-step form should not cost the student the
// half they have typed. Only these fields are kept, and only for this tab:
// the password, its confirmation and the security answer are never written to
// browser storage at all.
const DRAFT_KEY = 'registrationDraft';
const DRAFT_FIELDS = [
  'name',
  'email',
  'phone',
  'gender',
  'studentId',
  'department',
  'course',
  'year',
  'section'
];

const readDraft = () => {
  try {
    const stored = JSON.parse(sessionStorage.getItem(DRAFT_KEY) || 'null');

    if (!stored || typeof stored !== 'object') return {};

    return Object.fromEntries(
      DRAFT_FIELDS.map((field) => [
        field,
        typeof stored[field] === 'string' ? stored[field] : ''
      ])
    );
  } catch {
    return {};
  }
};

const academicFailure = (field, value) => {
  if (field.name === 'studentId') return registerNumberFailure(value);

  return field.required && !String(value || '').trim()
    ? `Please enter your ${field.label.toLowerCase()}`
    : null;
};

const validateStep = (index, values) => {
  const errors = {};

  if (index === 0) {
    const nameProblem = nameFailure(values.name);

    if (nameProblem) errors.name = nameProblem;

    const emailProblem = emailFailure(values.email);

    if (emailProblem) errors.email = emailProblem;

    const phoneProblem = phoneFailure(values.phone);

    if (phoneProblem) errors.phone = phoneProblem;

    if (!values.gender) errors.gender = 'Please select your gender';

    const pictureProblem = profilePicFailure(values.profilePic);

    if (pictureProblem) errors.profilePic = pictureProblem.message;
  }

  if (index === 1) {
    for (const field of ACADEMIC_FIELDS) {
      const problem = academicFailure(field, values[field.name]);

      if (problem) errors[field.name] = problem;
    }
  }

  if (index === 2) {
    if (!values.password) {
      errors.password = 'Please choose a password';
    } else if (!passwordStrength(values.password).meetsPolicy) {
      errors.password = `Password is not strong enough. ${PASSWORD_REQUIREMENT_TEXT}.`;
    }

    if (!values.confirmPassword) {
      errors.confirmPassword = 'Please re-type your password';
    } else if (values.password !== values.confirmPassword) {
      errors.confirmPassword = 'Passwords do not match';
    }

    if (!values.securityQuestion) {
      errors.securityQuestion = 'Please choose a recovery question';
    }

    const answerProblem = securityAnswerFailure(values.securityAnswer);

    if (answerProblem) errors.securityAnswer = answerProblem;

    if (!values.termsAccepted) errors.termsAccepted = TERMS_REQUIREMENT_TEXT;
  }

  return errors;
};

// Label, control and its own error line, so every input in the wizard reports
// itself the same way.
const Field = ({
  id,
  label,
  icon: Icon,
  error,
  hint,
  className = '',
  children
}) => (
  <div className={className}>
    <label htmlFor={id} className="field-label flex items-center gap-2">
      {Icon ? <Icon size={17} /> : null}
      {label}
    </label>

    {children}

    {error ? (
      <p id={`${id}-error`} className="mt-2 text-xs font-semibold text-red-600">
        {error}
      </p>
    ) : hint ? (
      <p className="mt-2 text-xs leading-5 text-slate-500">{hint}</p>
    ) : null}
  </div>
);

const errorRing = (hasError) => (hasError ? 'field border-red-300' : 'field');

const Register = () => {
  const navigate = useNavigate();

  const [step, setStep] = useState(0);
  const [form, setForm] = useState(() => ({ ...EMPTY_FORM, ...readDraft() }));
  const [errors, setErrors] = useState({});
  const [error, setError] = useState('');
  const [questions, setQuestions] = useState([]);
  const [loading, setLoading] = useState(false);
  const [pictureBusy, setPictureBusy] = useState(false);
  const [created, setCreated] = useState(null);
  const [showToast, setShowToast] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [showAnswer, setShowAnswer] = useState(false);

  const panelRef = useRef(null);
  const firstPaint = useRef(true);
  const redirectTimer = useRef(null);
  const savingDraft = useRef(true);

  // The catalogue lives on the server so the list cannot be widened from the
  // browser. It is fetched before anyone has credentials.
  useEffect(() => {
    let cancelled = false;

    authAPI
      .getSecurityQuestions()
      .then(({ data }) => {
        if (!cancelled) setQuestions(data.questions || []);
      })
      .catch(() => {
        if (!cancelled) setQuestions([]);
      });

    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!savingDraft.current) return;

    const draft = Object.fromEntries(
      DRAFT_FIELDS.map((field) => [field, form[field]])
    );

    try {
      sessionStorage.setItem(DRAFT_KEY, JSON.stringify(draft));
    } catch {
      // A full or blocked storage area costs the refresh recovery only. The
      // form itself stays correct in memory.
    }
  }, [form]);

  // Moving between steps lands the caret on the first input of the new one.
  // Skipped on the first paint so loading the page does not scroll to it.
  useEffect(() => {
    if (firstPaint.current) {
      firstPaint.current = false;
      return;
    }

    panelRef.current
      ?.querySelector('input:not([type="hidden"]), select')
      ?.focus();
  }, [step]);

  useEffect(() => () => window.clearTimeout(redirectTimer.current), []);

  const setField = (name, value) => {
    setForm((prev) => ({ ...prev, [name]: value }));

    if (errors[name]) {
      setErrors((prev) => {
        const next = { ...prev };
        delete next[name];
        return next;
      });
    }
  };

  const handleChange = (event) =>
    setField(event.target.name, event.target.value);

  const handlePicture = async (event) => {
    const input = event.target;
    const file = input.files?.[0];

    input.value = '';

    if (!file) return;

    if (!isSupportedImage(file)) {
      setErrors((prev) => ({
        ...prev,
        profilePic: 'Please choose a PNG, JPG or WEBP image'
      }));
      return;
    }

    if (file.size > MAX_UPLOAD_BYTES) {
      setErrors((prev) => ({
        ...prev,
        profilePic: 'That image is too large. Please choose a smaller one.'
      }));
      return;
    }

    setPictureBusy(true);

    try {
      const dataUrl = await downscaleImage(file, 256);

      setField('profilePic', dataUrl);
    } catch (pickError) {
      setErrors((prev) => ({ ...prev, profilePic: pickError.message }));
    } finally {
      setPictureBusy(false);
    }
  };

  const goBack = () => {
    setError('');
    setStep((prev) => Math.max(prev - 1, 0));
  };

  const goNext = () => {
    const stepErrors = validateStep(step, form);

    setError('');

    if (Object.keys(stepErrors).length) {
      setErrors(stepErrors);
      return;
    }

    setErrors({});
    setStep((prev) => Math.min(prev + 1, STEPS.length - 1));
  };

  const handleSubmit = async (event) => {
    event.preventDefault();

    // A double-click on the last button must not open two accounts.
    if (loading) return;

    const merged = {};
    let firstInvalid = null;

    for (const index of [0, 1, 2]) {
      const stepErrors = validateStep(index, form);

      if (Object.keys(stepErrors).length) {
        Object.assign(merged, stepErrors);

        if (firstInvalid === null) firstInvalid = index;
      }
    }

    if (firstInvalid !== null) {
      setErrors(merged);
      setStep(firstInvalid);
      return;
    }

    setErrors({});
    setError('');
    setLoading(true);

    try {
      const response = await authAPI.signup({
        name: form.name.trim(),
        email: form.email.toLowerCase().trim(),
        phone: form.phone,
        gender: form.gender,
        ...(form.profilePic ? { profilePic: form.profilePic } : {}),
        studentId: form.studentId,
        department: form.department.trim(),
        course: form.course.trim(),
        year: form.year.trim(),
        ...(form.section.trim() ? { section: form.section.trim() } : {}),
        password: form.password,
        securityQuestion: form.securityQuestion,
        securityAnswer: form.securityAnswer.trim(),
        termsAccepted: true
      });

      const { token, user } = response.data;

      localStorage.setItem('token', token);
      localStorage.setItem('user', JSON.stringify(user));

      // Nothing from the wizard is left behind: the draft goes with the
      // tab, and the secrets are dropped from memory as soon as they are spent.
      // The ref stops the write-back: wiping the secrets below re-renders the
      // form, and the persistence effect would otherwise restore the draft it
      // has just deleted.
      savingDraft.current = false;

      try {
        sessionStorage.removeItem(DRAFT_KEY);
      } catch {
        // Ignored for the same reason the write is.
      }

      setForm((prev) => ({
        ...prev,
        password: '',
        confirmPassword: '',
        securityAnswer: ''
      }));

      setCreated({ name: user.name, email: user.email });
      setShowToast(true);

      redirectTimer.current = window.setTimeout(() => {
        navigate('/profile');
      }, 1600);
    } catch (submitError) {
      const message =
        submitError.response?.data?.message ||
        'An error occurred. Please try again.';
      const field = submitError.response?.data?.field;

      if (field && FIELD_STEP[field] !== undefined) {
        setErrors({ [field]: message });
        setStep(FIELD_STEP[field]);
      } else {
        setError(message);
      }
    } finally {
      setLoading(false);
    }
  };

  // =====================================================
  // STEP MARKUP
  // =====================================================

  const personalStep = (
    <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
      <Field id="name" label="Full name *" icon={User} error={errors.name}>
        <input
          id="name"
          name="name"
          value={form.name}
          onChange={handleChange}
          className={errorRing(errors.name)}
          placeholder="As it appears on your college record"
          autoComplete="name"
          aria-invalid={errors.name ? 'true' : undefined}
          aria-describedby={errors.name ? 'name-error' : undefined}
        />
      </Field>

      <Field
        id="email"
        label="College email address *"
        icon={Mail}
        error={errors.email}
      >
        <input
          id="email"
          name="email"
          type="email"
          value={form.email}
          onChange={handleChange}
          className={errorRing(errors.email)}
          placeholder="your.name@college.edu"
          autoComplete="email"
          aria-invalid={errors.email ? 'true' : undefined}
          aria-describedby={errors.email ? 'email-error' : undefined}
        />
      </Field>

      <Field
        id="phone"
        label="Phone number *"
        icon={Phone}
        error={errors.phone}
        hint="Include your country code if you have one, e.g. +92 300 1234567."
      >
        <input
          id="phone"
          name="phone"
          type="tel"
          value={form.phone}
          onChange={handleChange}
          className={errorRing(errors.phone)}
          placeholder="+92 300 1234567"
          autoComplete="tel"
          inputMode="tel"
          aria-invalid={errors.phone ? 'true' : undefined}
          aria-describedby={errors.phone ? 'phone-error' : undefined}
        />
      </Field>

      <Field id="gender" label="Gender *" error={errors.gender}>
        <select
          id="gender"
          name="gender"
          value={form.gender}
          onChange={handleChange}
          className={`${errorRing(errors.gender)} bg-white`}
          aria-invalid={errors.gender ? 'true' : undefined}
          aria-describedby={errors.gender ? 'gender-error' : undefined}
        >
          <option value="">Select gender</option>

          {GENDERS.map((option) => (
            <option key={option} value={option}>
              {option}
            </option>
          ))}
        </select>
      </Field>

      {/* PROFILE PICTURE */}
      <div className="md:col-span-2">
        <span className="field-label flex items-center gap-2">
          <Camera size={17} />
          Profile picture (optional)
        </span>

        <div className="flex flex-wrap items-center gap-4">
          {form.profilePic ? (
            <img
              src={form.profilePic}
              alt="Your profile picture preview"
              className="h-16 w-16 rounded-2xl border border-slate-200 object-cover"
            />
          ) : (
            <span className="flex h-16 w-16 items-center justify-center rounded-2xl border border-dashed border-slate-300 bg-slate-50 text-slate-400">
              <User size={22} />
            </span>
          )}

          <div className="flex flex-wrap gap-2">
            <label className="btn-secondary cursor-pointer">
              {pictureBusy
                ? 'Preparing image...'
                : form.profilePic
                  ? 'Choose another'
                  : 'Upload image'}

              <input
                type="file"
                accept="image/png,image/jpeg,image/webp"
                className="hidden"
                onChange={handlePicture}
                disabled={pictureBusy}
                aria-invalid={errors.profilePic ? 'true' : undefined}
                aria-describedby={
                  errors.profilePic ? 'profilePic-error' : undefined
                }
              />
            </label>

            {form.profilePic ? (
              <button
                type="button"
                onClick={() => setField('profilePic', '')}
                className="btn-soft"
              >
                Remove
              </button>
            ) : null}
          </div>
        </div>

        {errors.profilePic ? (
          <p
            id="profilePic-error"
            className="mt-2 text-xs font-semibold text-red-600"
          >
            {errors.profilePic}
          </p>
        ) : (
          <p className="mt-2 text-xs leading-5 text-slate-500">
            Square images look best. The picture is resized in your browser
            before it is saved.
          </p>
        )}
      </div>
    </div>
  );

  const academicStep = (
    <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
      {ACADEMIC_FIELDS.map((field) => (
        <Field
          key={field.name}
          id={field.name}
          label={`${field.label}${field.required ? ' *' : ''}`}
          icon={field.name === 'studentId' ? BookOpen : undefined}
          error={errors[field.name]}
          hint={field.hint}
          className={field.name === 'section' ? 'md:col-span-2' : undefined}
        >
          <input
            id={field.name}
            name={field.name}
            value={form[field.name]}
            onChange={handleChange}
            className={errorRing(errors[field.name])}
            placeholder={field.placeholder}
            autoComplete={field.name === 'studentId' ? 'username' : 'off'}
            aria-invalid={errors[field.name] ? 'true' : undefined}
            aria-describedby={
              errors[field.name] ? `${field.name}-error` : undefined
            }
          />
        </Field>
      ))}
    </div>
  );

  const accountStep = (
    <div className="space-y-5">
      {/* PASSWORD */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <Field
          id="password"
          label="Password *"
          icon={Lock}
          error={errors.password}
        >
          <div className="relative">
            <input
              id="password"
              name="password"
              type={showPassword ? 'text' : 'password'}
              value={form.password}
              onChange={handleChange}
              className={`${errorRing(errors.password)} pr-12`}
              placeholder="Create a strong password"
              autoComplete="new-password"
              aria-invalid={errors.password ? 'true' : undefined}
              aria-describedby={errors.password ? 'password-error' : undefined}
            />

            <button
              type="button"
              onClick={() => setShowPassword((prev) => !prev)}
              aria-label={showPassword ? 'Hide password' : 'Show password'}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-black"
            >
              {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
            </button>
          </div>
        </Field>

        <Field
          id="confirmPassword"
          label="Confirm password *"
          icon={Lock}
          error={errors.confirmPassword}
        >
          <input
            id="confirmPassword"
            name="confirmPassword"
            type={showPassword ? 'text' : 'password'}
            value={form.confirmPassword}
            onChange={handleChange}
            className={errorRing(errors.confirmPassword)}
            placeholder="Re-type your password"
            autoComplete="new-password"
            aria-invalid={errors.confirmPassword ? 'true' : undefined}
            aria-describedby={
              errors.confirmPassword ? 'confirmPassword-error' : undefined
            }
          />

          <p
            className={
              !form.confirmPassword
                ? 'mt-2 text-xs text-slate-500'
                : form.password === form.confirmPassword
                  ? 'mt-2 text-xs font-semibold text-emerald-600'
                  : 'mt-2 text-xs font-semibold text-red-600'
            }
          >
            {!form.confirmPassword
              ? 'Type the same password twice.'
              : form.password === form.confirmPassword
                ? 'Passwords match'
                : 'Passwords do not match'}
          </p>
        </Field>
      </div>

      <PasswordStrength value={form.password} />

      <PasswordRules value={form.password} />

      {/* SECURITY QUESTION */}
      <div className="blue-panel">
        <p className="eyebrow mb-2 flex items-center gap-2">
          <HelpCircle size={15} />
          Recovery question
        </p>

        <p className="text-xs leading-5 text-[#145f82]">
          This is how you get back in if you forget your password. There is no
          email link and no one-time code. Pick one whose answer you will still
          know in three years - only an encrypted copy of the answer is stored,
          never the answer itself.
        </p>
      </div>

      <Field
        id="securityQuestion"
        label="Choose a question *"
        icon={ShieldCheck}
        error={errors.securityQuestion}
      >
        <select
          id="securityQuestion"
          name="securityQuestion"
          value={form.securityQuestion}
          onChange={handleChange}
          className={`${errorRing(errors.securityQuestion)} bg-white`}
          aria-invalid={errors.securityQuestion ? 'true' : undefined}
          aria-describedby={
            errors.securityQuestion ? 'securityQuestion-error' : undefined
          }
        >
          <option value="">Select a question</option>

          {questions.map((question) => (
            <option key={question.id} value={question.id}>
              {question.label}
            </option>
          ))}
        </select>
      </Field>

      <Field
        id="securityAnswer"
        label="Your answer *"
        icon={ShieldCheck}
        error={errors.securityAnswer}
        hint="Capital letters and extra spaces are ignored, so New York and new york are the same answer."
      >
        <div className="relative">
          <input
            id="securityAnswer"
            name="securityAnswer"
            type={showAnswer ? 'text' : 'password'}
            value={form.securityAnswer}
            onChange={handleChange}
            className={`${errorRing(errors.securityAnswer)} pr-12`}
            placeholder="Only you would know this"
            autoComplete="off"
            aria-invalid={errors.securityAnswer ? 'true' : undefined}
            aria-describedby={
              errors.securityAnswer ? 'securityAnswer-error' : undefined
            }
          />

          <button
            type="button"
            onClick={() => setShowAnswer((prev) => !prev)}
            aria-label={showAnswer ? 'Hide answer' : 'Show answer'}
            className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-black"
          >
            {showAnswer ? <EyeOff size={18} /> : <Eye size={18} />}
          </button>
        </div>
      </Field>

      {/* TERMS */}
      <div>
        <label
          htmlFor="termsAccepted"
          className="flex cursor-pointer items-start gap-3 rounded-2xl border border-slate-200 bg-slate-50 p-4"
        >
          <input
            id="termsAccepted"
            name="termsAccepted"
            type="checkbox"
            checked={form.termsAccepted}
            onChange={(event) => setField('termsAccepted', event.target.checked)}
            className="mt-0.5 h-5 w-5 shrink-0 accent-[#2d7a9b]"
            aria-invalid={errors.termsAccepted ? 'true' : undefined}
            aria-describedby={
              errors.termsAccepted ? 'termsAccepted-error' : undefined
            }
          />

          <span className="text-xs leading-5 text-slate-600">
            I confirm this is my own college account, that the details above are
            mine, and that I will keep my password and recovery answer to myself.
            I understand my name and register number can appear in club
            leaderboards and at event check-in.
          </span>
        </label>

        {errors.termsAccepted ? (
          <p
            id="termsAccepted-error"
            className="mt-2 text-xs font-semibold text-red-600"
          >
            {errors.termsAccepted}
          </p>
        ) : null}
      </div>
    </div>
  );

  const panels = [personalStep, academicStep, accountStep];

  // =====================================================
  // SHELL
  // =====================================================

  const shell = (children) => (
    <div className="auth-shell">
      {showToast && created && (
        <Toast
          message="Account created. Opening your profile..."
          type="success"
          onClose={() => setShowToast(false)}
        />
      )}

      <div className="auth-card">
        {/* LOGO */}
        <button
          type="button"
          onClick={() => navigate('/')}
          className="mx-auto mb-7 flex items-center gap-3"
        >
          <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-slate-900 text-white shadow-sm">
            <GraduationCap size={22} strokeWidth={1.8} />
          </span>

          <span className="text-xl font-black text-black">Campus Clubs</span>
        </button>

        {/* HEADER */}
        <div className="mb-7 text-center">
          <p className="eyebrow mb-3">Create account</p>

          <h1 className="text-3xl font-black text-black">
            {created ? 'You are all set' : 'Start your campus profile'}
          </h1>

          {!created ? (
            <p className="mt-3 text-sm leading-6 text-slate-600">
              Three short steps: your details, your programme, then your
              password and recovery question.
            </p>
          ) : null}
        </div>

        {/* PROGRESS */}
        {!created ? (
          <ol className="mb-8 flex items-center gap-2">
            {STEPS.map((item, index) => {
              const done = index < step;
              const current = index === step;

              return (
                <React.Fragment key={item.id}>
                  <li
                    className="flex items-center gap-2"
                    aria-current={current ? 'step' : undefined}
                  >
                    <span
                      className={
                        done
                          ? 'flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#157f5b] text-white'
                          : current
                            ? 'flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#145f82] text-sm font-black text-white'
                            : 'flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-slate-300 bg-white text-sm font-black text-slate-400'
                      }
                    >
                      {done ? <Check size={16} /> : index + 1}
                    </span>

                    <span className="hidden flex-col sm:flex">
                      <span
                        className={
                          current
                            ? 'text-xs font-black text-black'
                            : 'text-xs font-bold text-slate-500'
                        }
                      >
                        {item.title}
                      </span>

                      <span className="text-[10px] text-slate-400">
                        {item.caption}
                      </span>
                    </span>
                  </li>

                  {index < STEPS.length - 1 ? (
                    <span
                      aria-hidden
                      className={
                        index < step
                          ? 'h-0.5 flex-1 rounded-full bg-[#157f5b]'
                          : 'h-0.5 flex-1 rounded-full bg-slate-200'
                      }
                    />
                  ) : null}
                </React.Fragment>
              );
            })}
          </ol>
        ) : null}

        {/* FORM-WIDE ERROR */}
        {error ? (
          <div
            role="alert"
            aria-live="polite"
            className="mb-5 rounded-2xl border border-red-200 bg-red-50 p-4 text-sm font-semibold text-red-700"
          >
            {error}
          </div>
        ) : null}

        {children}

        {/* LOGIN */}
        {!created ? (
          <p className="mt-7 text-center text-sm font-semibold text-slate-600">
            Already have an account?

            <button
              type="button"
              onClick={() => navigate('/login')}
              className="ml-2 font-black text-[#145f82] hover:text-black"
            >
              Login
            </button>
          </p>
        ) : null}
      </div>
    </div>
  );

  if (created) {
    return shell(
      <div className="space-y-5 text-center">
        <CheckCircle2 size={44} className="mx-auto text-emerald-600" />

        <p className="text-sm leading-6 text-slate-600">
          Welcome, <span className="font-bold text-black">{created.name}</span>.
          Your account is open and you are signed in as a student. Club leaders
          and administrators are appointed separately, so an administrator can
          raise your role once your club is approved.
        </p>

        <button
          type="button"
          onClick={() => navigate('/profile')}
          className="btn-primary w-full"
        >
          Go to my profile
        </button>
      </div>
    );
  }

  return shell(
    <form onSubmit={handleSubmit} className="space-y-6">
      {/* key remounts the panel so the step-in animation runs on every move */}
      <div key={step} ref={panelRef} className="animate-step-in">
        {panels[step]}
      </div>

      {/* NAVIGATION */}
      <div className="flex flex-col-reverse gap-3 sm:flex-row">
        {step > 0 ? (
          <button
            type="button"
            onClick={goBack}
            className="btn-secondary flex flex-1 items-center justify-center gap-2"
          >
            <ArrowLeft size={16} />
            Back
          </button>
        ) : null}

        {step < STEPS.length - 1 ? (
          <button
            type="button"
            onClick={goNext}
            className="btn-primary flex flex-1 items-center justify-center gap-2"
          >
            Continue
            <ArrowRight size={16} />
          </button>
        ) : (
          <button
            type="submit"
            disabled={loading || pictureBusy}
            className="btn-primary flex flex-1 items-center justify-center gap-2"
          >
            {loading ? 'Creating your account...' : 'Create account'}
          </button>
        )}
      </div>
    </form>
  );
};

export default Register;
