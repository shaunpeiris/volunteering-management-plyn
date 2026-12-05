import type { Settings } from './settings'

// Plain text only: emojis don't show on every phone or WhatsApp version.
export const TEMPLATES: Record<string, { name: string; text: string }> = {
  welcome_adhoc: {
    name: 'Welcome: Ad-hoc',
    text: "Hello {first_name}! I'm {sender_name} from the Volunteer Management Team at Paya Lebar Youth Network (PLYN). Thank you for signing up to volunteer with us! We share upcoming events in our Telegram channel, and you can sign up whenever you're free, with no fixed commitment: {telegram_channel}. If you'd like to help plan events too, join here: {telegram_group}. Feel free to ask me anything!",
  },
  welcome_grl: {
    name: 'Welcome: GRL-interested',
    text: "Hello {first_name}! I'm {sender_name} from PLYN's Volunteer Management Team. Thanks for signing up, and for your interest in organising and planning community events with us! Here's how it works: (1) fill in the PA Volunteer Registration form ({pa_form_link}) and email it to {pa_contact}. (2) Once PA approves it, you'll join us as an Observer, starting with a short Observers Brief before our monthly meeting. (3) Within 6 months, Observers attend 3 monthly meetings. (4) Then we'll have a casual coffee chat before you become a Grassroots Leader! Meanwhile, do join our Telegram for events: {telegram_channel} and {telegram_group}. Happy to answer any questions!",
  },
  grl_followup: {
    name: 'GRL-interest follow-up',
    text: "Hi {first_name}! Just checking in from PLYN. Were you able to submit the PA Volunteer Registration form ({pa_form_link})? No rush. Let me know if anything's unclear, or if you'd prefer to keep volunteering ad-hoc for now!",
  },
  observer_invite: {
    name: 'Observer brief invite',
    text: "Hello {first_name}! I'm {sender_name} from the Volunteer Management Team in the Paya Lebar Youth Network (PLYN)! Hope you're well.\n\nThank you for indicating your interest to volunteer with us and submitting your registration form to the People's Association (PA) for approval!\n\nGood news! Your registration has been processed by PA, and we are very glad for you to join us in-person for our Observers Brief for new volunteers, where we will share more details about PLYN, what you can expect, and address any questions you might have!\n\nThe Brief will be held at the Conference Room at Paya Lebar Kovan CC on {next_brief_date} at 7.30pm, before our monthly Youth Network committee meeting from 8pm to 9pm. Would you be available to join us from 7.30pm to 9pm?\n\nAlso a gentle reminder to join our Telegram links to stay updated with our PLYN events if you have not yet done so! These events will also be avenues for you to gain exposure in organising and planning events with us (no obligations!)\na) Event participation (Telegram Channel): Sign up to participate in our events, sign-up forms will be shared at {telegram_channel}\nb) Event planning (Telegram Group): Indicate your interest to support the planning of specific events, sign-ups will be shared at {telegram_group}\n\nFeel free to let me know if you have any questions, and looking forward to your response!",
  },
  observer_nudge: {
    name: 'Observer progress nudge',
    text: "Hi {first_name}! Hope you're doing well. A quick update on your Observer journey: you've attended {meetings_attended} of 3 monthly meetings, and your window ends on {window_end_date}. Our next meeting is {next_meeting_date}, 8pm at PLKCC. Would love to see you there! If the timing's been tricky, let me know and we'll work something out.",
  },
  coffee_chat: {
    name: 'Coffee chat invite',
    text: "Hi {first_name}! Thank you for being so consistent at our meetings. You've completed your Observer meetings! We'd love to have a casual coffee chat with you and some of our KOBs. When are you free in the next two weeks?",
  },
  grl_checkin: {
    name: 'GRL check-in (gentle)',
    text: "Hi {first_name}! It's {sender_name} from VM. We've missed you at recent meetings and just wanted to check in on how you're doing. Our next one is {next_meeting_date}, and it'd be great to see you! If life's gotten busy, totally understandable. Let us know what works for you.",
  },
  reengage: {
    name: 'Re-engagement / GRM option',
    text: "Hi {first_name}! Hope all's well. We haven't seen you at PLYN meetings in a while, and wanted to reach out personally. Would you still like to stay involved? If monthly meetings are tough right now, you could also continue as a Grassroots Member in a lighter capacity, with no meeting expectations. Happy to have a quick chat!",
  },
  no_reply_nudge: {
    name: 'No-reply second nudge',
    text: "Hi {first_name}! Just bumping this up in case it got buried. No pressure at all. Let me know either way!",
  },
}

export const templateText = (key: string, s: Settings) => s.templates[key] ?? TEMPLATES[key]?.text ?? ''

/** Fill {placeholders}. Missing values are reported so the message is never sent with blanks. */
export function render(text: string, vars: Record<string, string | number | null | undefined>) {
  const missing = new Set<string>()
  const out = text.replace(/\{(\w+)\}/g, (_, k) => {
    const v = vars[k]
    if (v === null || v === undefined || v === '') { missing.add(k); return `{${k}}` }
    return String(v)
  })
  return { text: out, missing: [...missing] }
}

const digits = (phone: string | null) => (phone ?? '').replace(/\D/g, '')
/** Only Singapore mobile numbers get WhatsApp/Telegram links. */
export const sgNumber = (phone: string | null) => {
  const d = digits(phone)
  return /^65[89]\d{7}$/.test(d) ? d : /^[89]\d{7}$/.test(d) ? '65' + d : null
}
export const whatsappLink = (phone: string | null, text: string) => {
  const n = sgNumber(phone)
  return n ? `https://wa.me/${n}?text=${encodeURIComponent(text)}` : null
}
export const telegramLink = (phone: string | null) => {
  const n = sgNumber(phone)
  return n ? `https://t.me/+${n}` : null
}

export const MISSING_HINT: Record<string, string> = {
  pa_contact: 'Set "pa contact" (the PA staff\'s name and email) in Settings → Message templates → Links first.',
  next_meeting_date: 'Set the next meeting date in Settings first.',
  next_brief_date: 'Set the next Observers Brief date in Settings first.',
  window_end_date: 'They haven\'t been listed as an Observer in any minutes yet.',
  meetings_attended: 'They haven\'t appeared in any minutes yet.',
  first_name: 'Enter a first name.',
  sender_name: 'Set your name in Settings.',
}
