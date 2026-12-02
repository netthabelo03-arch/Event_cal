// Terms and Privacy. Open to everyone, signed in or not.
//
// IMPORTANT: this wording is a plain-language DRAFT written to make the app
// complete for testing. It is not legal advice and has not been reviewed by a
// lawyer. It must be reviewed, and the [bracketed] details filled in, before
// real users are invited (see docs/launch-checklist.md).

import { brand, el, linkTo } from '../dom.js';

/** Shown at the top of both pages until the wording has been reviewed. */
export const LEGAL_STATUS = 'Draft, last updated 2 December 2026. This wording is still to be reviewed by a lawyer before launch.';

export const TERMS = [
  ['Who we are', ['plusespot is run by [company or owner name], based in Johannesburg, South Africa. You can reach us at [contact email].']],
  ['Using plusespot without an account', [
    'Anyone can browse events and music and open the page of an event, song, artist or Host.',
    'Without an account you can play up to 3 different songs on each device. After that, and to buy tickets, set reminders, follow artists, like songs, report something or post content, you need a free account.',
  ]],
  ['Your account', [
    'Give a real email address and keep your password to yourself.',
    'You are responsible for what happens under your account. Tell us if you think someone else is using it.',
  ]],
  ['Goers, Hosts and Artists', [
    'Everyone starts as a Goer. You can switch to Host to promote events or to Artist to post music.',
    'Hosts and Artists must only post content they have the right to post: your own event, your own music, and video you are allowed to use.',
    'A Host may invite artists who have music on plusespot to an event. An artist is shown as playing only after they accept the invite, and can step out at any time. A Host must not say or suggest that an artist is playing unless that artist has agreed.',
  ]],
  ['What you may not post', [
    'Nothing illegal, hateful, sexually explicit, violent or misleading, and nothing that uses someone else\'s work without permission.',
    'Every event and track is checked before it goes live. We may refuse it or take it down, and we tell you why.',
    'Files you upload but never post are deleted after about 2 days. Everything that has been part of a posted event or track is kept while it is on plusespot.',
  ]],
  ['Events', [
    'Each event has a start and an end date and time, set by the Host. An event shows to the public until it ends. After that only the Host, our Admins and people with tickets can see it.',
    'A Host can ask us to move an event\'s end later, up to 31 days after the start. The end only changes if we approve the request.',
  ]],
  ['Tickets', [
    'Tickets are sold by the Host of the event, not by plusespot. The Host is responsible for the event taking place as described.',
    'Tickets can be bought until the event ends, while there are tickets left.',
    'Buyers pay the ticket price plus a booking fee, shown before paying. The booking fee covers the card payment fee (2.9% + R1, plus VAT, on the whole amount). plusespot keeps 5% of each ticket sold, paid by the Host from the ticket price.',
    'Payments are made by card through Paystack. plusespot never sees or stores your card details.',
    'Each ticket has its own code and lets one person in once. The Host, or door staff using a scanner link the Host gives them, check tickets at the door.',
  ]],
  ['Refunds', [
    'If you cancel your tickets, what you get back depends on how long before the start you cancel: 50% of the ticket price 14 days or more before, 25% from 14 days to 7 days before, and nothing in the last 7 days.',
    'A Host can close refunds earlier for their event (no refunds at all, or none from 7 or 14 days before the start). The ticket box shows the rule for that event, what you would get back now and when it drops, before you pay.',
    'The booking fee is not refunded when you cancel. The part of the ticket price that is not refunded stays with the Host.',
    'If the Host cancels the event, everyone gets everything back, including the booking fee.',
    'Refunds go back to the card you paid with and can take up to 10 business days to show.',
  ]],
  ['Boosts', ['A Host can pay to show an event first, marked Promoted, for 1, 3 or 7 days. A boost that has started is not refunded.']],
  ['Music', [
    'Songs are for listening on plusespot only. You may not download, record, copy or share a full song outside plusespot. The only part of a song you may share outside plusespot is its short video clip, using the Share button, and a link that opens the song on plusespot.',
    'Play counts, follower counts and monthly listeners are shown as numbers. They are a guide and may change.',
    'Artists get a gold tick at 1,000 monthly listeners (logged-in people who played their songs in the last 28 days), a platinum tick with 100,000 plays as well, and a diamond tick with 1,000,000 plays. A tick lasts while the artist keeps 1,000 or more monthly listeners. Ticks show how much an artist is listened to on plusespot; they do not confirm who an artist is.',
  ]],
  ['Reports and disputes', [
    'Anyone signed in can report an event or track. We look at every report and may take the item down.',
    'An Artist who posted the wrong track can file a dispute and gets a ticket number and an answer within 24 hours.',
  ]],
  ['Reminders', ['Reminders are a convenience. A reminder that arrives late or not at all is not a reason for a refund.']],
  ['Changes and ending', [
    'We may change these terms and will show the date of the latest version here.',
    'You can stop using plusespot at any time and ask us to delete your account. We may close accounts that break these terms.',
  ]],
  ['The law', ['These terms follow the law of South Africa. [Liability and dispute wording to be added by a lawyer.]']],
];

export const PRIVACY = [
  ['In short', ['We collect only what plusespot needs to work, we do not sell it, and you can ask to see or delete it. This page follows South Africa\'s Protection of Personal Information Act (POPIA).']],
  ['What we collect', [
    'Your email address and password (the password is stored scrambled; we cannot read it).',
    'Your name and role, if you add them to your profile. A Host\'s or Artist\'s name is shown publicly on what they post.',
    'What you post: events, tracks, video clips and audio.',
    'What you do: reminders you set, tickets you buy, refunds you ask for, artists you follow, songs you like, disputes and reports you send.',
    'If you are a Host: the names you give your door scanners, and which scanner checked in each ticket.',
    'If you switch on phone notifications, an address for your browser so we can send them.',
    'Plays and page views are counted without recording who watched or listened.',
    'When you play a song while logged in, we note that you listened to that artist that day (not which song), to count each artist\'s monthly listeners. Only the count is ever shown, and these notes are deleted after 35 days.',
  ]],
  ['Kept on your own device', [
    'Your browser keeps a few things on your phone or computer, not on our systems: the songs you played recently (for quick picks), how many free songs you have played without an account, which side of Discover you last chose, and where to take you back to after you log in.',
    'Clearing your browser data removes them.',
  ]],
  ['What we do not collect', ['We never see or store your card details. Payments are handled by Paystack.']],
  ['Why we use it', [
    'To run your account, show events and music, send the reminders you asked for, issue your tickets and check them at the door.',
    'To work out what is trending, from page views and tickets sold, without recording who viewed.',
    'To review content, handle reports and disputes, and keep the app safe.',
  ]],
  ['Who helps us run plusespot', [
    'Supabase stores accounts, content and files. GitHub hosts the app itself. Paystack takes payments and pays Hosts. [Email service] will send reminder emails.',
    'These companies may store data outside South Africa. [Confirm where, and the agreements in place, before launch.]',
  ]],
  ['What other people can see', [
    'Anyone can see live events and songs, and the name a Host or Artist posts under.',
    'Who you follow and which songs you like are private. An Artist sees how many followers they have, never who they are.',
    'A Host sees how many tickets were taken and each ticket\'s code and whether it was used, not who bought it.',
    'An artist\'s name shows on an event only after they accept the Host\'s invite.',
    'Admins can see content and reports in order to review them.',
  ]],
  ['How long we keep it', [
    'For as long as you have an account. Uploads that are never posted are deleted after about 2 days.',
    '[Retention periods for tickets and payment records to be confirmed.]',
  ]],
  ['Your choices', [
    'You can change your name and role in your profile, unfollow artists, unlike songs, and switch phone notifications off at any time.',
    'You can ask for a copy of your information, ask us to correct it, or ask us to delete your account, by writing to [contact email].',
    'If you are unhappy with how we handle your information, you can complain to the Information Regulator of South Africa.',
  ]],
  ['Children', ['plusespot is not meant for children under 18 without a parent\'s or guardian\'s consent. [Confirm the age rule before launch.]']],
];

function page(title, sections, other) {
  const back = linkTo('#/', 'Back to Discover');
  back.className = 'text-link';
  const blocks = sections.map(([heading, paragraphs]) => el('section', { class: 'stack legal__section' }, [
    el('h2', { class: 'section__title', text: heading }),
    ...paragraphs.map((text) => el('p', { class: 'detail__text', text })),
  ]));
  return [
    brand(),
    back,
    el('h1', { class: 'title', text: title }),
    el('p', { class: 'notice', text: LEGAL_STATUS }),
    ...blocks,
    el('p', { class: 'link-row' }, ['See also: ', linkTo(other.href, other.text)]),
  ];
}

export function renderTerms() {
  return page('Terms of use', TERMS, { href: '#/privacy', text: 'Privacy' });
}

export function renderPrivacy() {
  return page('Privacy', PRIVACY, { href: '#/terms', text: 'Terms of use' });
}

/** Links for the foot of a page. */
export function legalLinks() {
  return el('p', { class: 'legal-links' }, [linkTo('#/terms', 'Terms'), ' · ', linkTo('#/privacy', 'Privacy')]);
}
