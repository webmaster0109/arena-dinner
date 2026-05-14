import { useMemo, useState } from 'react';
import { Clock3, Mail, MessageSquareMore, Phone } from 'lucide-react';

import { PageShell } from '../components/layout/PageShell';
import { Button } from '../components/ui/Button';
import { Input, Textarea } from '../components/ui/Input';
import { useNotification } from '../context/NotificationContext';
import { useSiteSettings } from '../context/SiteSettingsContext';
import { ApiError, supportApi, type ContactSubmissionPayload } from '../lib/api';

type ContactFormState = ContactSubmissionPayload;
type ContactFormErrors = Partial<Record<keyof ContactFormState, string>>;

const INITIAL_FORM: ContactFormState = {
  name: '',
  email: '',
  phone_number: '',
  subject: '',
  message: '',
};

function validateForm(form: ContactFormState): ContactFormErrors {
  const errors: ContactFormErrors = {};
  const name = form.name.trim();
  const email = form.email.trim();
  const phone = (form.phone_number || '').trim();
  const subject = form.subject.trim();
  const message = form.message.trim();

  if (name.length < 2) {
    errors.name = 'Name must be at least 2 characters.';
  }

  if (!email) {
    errors.email = 'Email is required.';
  } else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    errors.email = 'Enter a valid email address.';
  }

  if (phone && !/^[+]?[0-9][0-9\s\-()]{6,19}$/.test(phone)) {
    errors.phone_number = 'Enter a valid phone number.';
  }

  if (subject.length < 5) {
    errors.subject = 'Subject must be at least 5 characters.';
  }
  if (subject.length > 180) {
    errors.subject = 'Subject cannot exceed 180 characters.';
  }

  if (message.length < 20) {
    errors.message = 'Message must be at least 20 characters.';
  }
  if (message.length > 2000) {
    errors.message = 'Message cannot exceed 2000 characters.';
  }

  return errors;
}

export function ContactPage() {
  const { notify } = useNotification();
  const { settings } = useSiteSettings();
  const [form, setForm] = useState<ContactFormState>(INITIAL_FORM);
  const [errors, setErrors] = useState<ContactFormErrors>({});
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [submissionId, setSubmissionId] = useState('');

  const websiteName = settings.website_name || 'ArenaDinner';
  const supportEmail = settings.support_email || 'support@arenadinner.com';
  const messageCount = useMemo(() => form.message.trim().length, [form.message]);

  const setField = <K extends keyof ContactFormState>(field: K, value: ContactFormState[K]) => {
    setForm((prev) => ({ ...prev, [field]: value }));
    if (errors[field]) {
      setErrors((prev) => ({ ...prev, [field]: undefined }));
    }
  };

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    const nextErrors = validateForm(form);
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) return;

    setSubmitting(true);
    try {
      const payload: ContactSubmissionPayload = {
        name: form.name.trim(),
        email: form.email.trim().toLowerCase(),
        phone_number: (form.phone_number || '').trim() || undefined,
        subject: form.subject.trim(),
        message: form.message.trim(),
      };

      const response = await supportApi.contactUs(payload);
      setSubmitted(true);
      setSubmissionId(response.submission_id);
      setForm(INITIAL_FORM);
      notify('success', 'Message sent', response.detail);
    } catch (error) {
      const message =
        error instanceof ApiError
          ? error.detail
          : 'We could not submit your request right now. Please try again.';
      notify('warning', 'Submission failed', message);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <PageShell variant="public">
      <div className="max-w-7xl mx-auto px-6 py-12 md:py-16">
        <div className="grid grid-cols-1 xl:grid-cols-5 gap-6">
          <section className="xl:col-span-3 arena-card-premium p-6 md:p-8">
            <p className="text-2xs uppercase tracking-[0.22em] text-cyan-300 font-semibold">Contact Us</p>
            <h1 className="font-display text-4xl md:text-5xl text-white mt-3">Talk To The {websiteName} Team</h1>
            <p className="text-slate-400 mt-4 max-w-2xl leading-7">
              Send your inquiry and our support team will respond via email. Only real and complete details help us resolve issues quickly.
            </p>

            <form className="mt-8 space-y-5" onSubmit={handleSubmit} noValidate>
              <div className="grid md:grid-cols-2 gap-4">
                <Input
                  label="Full Name"
                  value={form.name}
                  onChange={(event) => setField('name', event.target.value)}
                  placeholder="Your full name"
                  error={errors.name}
                  required
                />
                <Input
                  label="Email"
                  type="email"
                  value={form.email}
                  onChange={(event) => setField('email', event.target.value)}
                  placeholder="you@example.com"
                  icon={<Mail size={16} />}
                  error={errors.email}
                  required
                />
              </div>

              <div className="grid md:grid-cols-2 gap-4">
                <Input
                  label="Phone Number (Optional)"
                  value={form.phone_number || ''}
                  onChange={(event) => setField('phone_number', event.target.value)}
                  placeholder="+91 98xxxxxxxx"
                  icon={<Phone size={16} />}
                  error={errors.phone_number}
                />
                <Input
                  label="Subject"
                  value={form.subject}
                  onChange={(event) => setField('subject', event.target.value)}
                  placeholder="Brief reason for contacting us"
                  icon={<MessageSquareMore size={16} />}
                  error={errors.subject}
                  required
                />
              </div>

              <Textarea
                label="Message"
                rows={7}
                value={form.message}
                onChange={(event) => setField('message', event.target.value)}
                placeholder="Describe your issue or question with relevant details."
                error={errors.message}
                hint={`${messageCount}/2000 characters`}
                required
              />

              <div className="flex items-center justify-between gap-4 flex-wrap">
                <p className="text-xs text-slate-500">
                  Only unique and complete submissions are processed. Spam/rate-limited requests are blocked.
                </p>
                <Button type="submit" size="lg" loading={submitting}>
                  Send Message
                </Button>
              </div>
            </form>

            {submitted && (
              <div className="mt-6 rounded-xl border border-success-500/40 bg-success-500/10 p-4">
                <p className="text-success-400 font-semibold">Submission received</p>
                <p className="text-sm text-slate-300 mt-1">Reference ID: {submissionId.slice(0, 8).toUpperCase()}</p>
              </div>
            )}
          </section>

          <aside className="xl:col-span-2 space-y-4">
            <div className="arena-card-premium p-5">
              <p className="text-2xs uppercase tracking-[0.2em] text-slate-500 font-semibold">Support Inbox</p>
              <a
                href={`mailto:${supportEmail}`}
                className="inline-flex items-center gap-2 mt-2 text-cyan-300 hover:text-cyan-200 transition-colors"
              >
                <Mail size={15} />
                {supportEmail}
              </a>
              <p className="text-xs text-slate-500 mt-3">All contact form requests are delivered to this support mailbox.</p>
            </div>

            <div className="arena-card-premium p-5">
              <div className="flex items-center gap-2 text-gold-300">
                <Clock3 size={15} />
                <p className="text-2xs uppercase tracking-[0.2em] font-semibold">Response Window</p>
              </div>
              <p className="text-slate-300 mt-3 text-sm leading-6">
                Most inquiries are acknowledged within 24 hours. High-priority account and payment issues are handled first.
              </p>
            </div>

            <div className="arena-card-premium p-5">
              <p className="text-2xs uppercase tracking-[0.2em] text-slate-500 font-semibold">Submission Quality</p>
              <ul className="mt-3 space-y-2 text-sm text-slate-300">
                <li>Use the same email linked to your account for faster resolution.</li>
                <li>Add payment IDs or tournament IDs inside message when relevant.</li>
                <li>Avoid duplicate submissions for the same issue.</li>
              </ul>
            </div>
          </aside>
        </div>
      </div>
    </PageShell>
  );
}
