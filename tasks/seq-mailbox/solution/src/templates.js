import { UserError } from './errors.js';

// The subject starts with the ticket number, so that an answer finds its ticket (see mail.js).
const SUBJECT = '[#{{id}}] {{title}}';

export const TEMPLATES = {
  received: {
    subject: SUBJECT,
    text: `Hello {{name}},

thank you for your message. We have received it as ticket #{{id}} and will answer as soon as we can.
Just reply to this mail if you want to add something.`,
  },
  reminder: {
    subject: SUBJECT,
    text: `Hello {{name}},

we are still waiting for your answer on ticket #{{id}}.
Could you have a short look? As soon as we hear from you, we will carry on.`,
  },
  closed: {
    subject: SUBJECT,
    text: `Hello {{name}},

we have closed ticket #{{id}}. We hope that everything is fine now.
If not, just reply to this mail within 14 days and we will pick it up again.`,
  },
};

// One pass over the template, and the replacement is a function: values are inserted literally,
// so "{{" or "$&" in a value is neither expanded nor interpreted.
function fill(template, values, name) {
  return template.replace(/\{\{(\w+)\}\}/g, (_, key) => {
    const value = Object.hasOwn(values, key) ? values[key] : undefined;
    if (value === undefined || value === null) throw new UserError(`template ${name} needs a value for {{${key}}}`);
    return String(value);
  });
}

export function renderTemplate(name, values = {}) {
  if (!Object.hasOwn(TEMPLATES, name)) throw new UserError(`unknown template "${name}", use one of ${Object.keys(TEMPLATES).join(', ')}`);
  const { subject, text } = TEMPLATES[name];
  return { subject: fill(subject, values, name), text: fill(text, values, name) };
}
