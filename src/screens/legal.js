// Terms and Privacy. Open to everyone, signed in or not.
//
// IMPORTANT: this wording is a plain-language DRAFT written to make the app
// complete for testing. It is not legal advice and has not been reviewed by a
// lawyer. It must be reviewed, and the [bracketed] details filled in, before
// real users are invited (see docs/launch-checklist.md).

import { brand, el, linkTo } from '../dom.js';

/** Shown at the top of both pages until the wording has been reviewed. */
export const LEGAL_STATUS = 'Draft, last updated 12 December 2026. This wording is still to be reviewed by a lawyer before launch.';

export const TERMS = [
  ['Who we are', ['plusespot is run by MYD Studio (Pty) Ltd, registration number 2025/734126/07, based in Johannesburg, South Africa. You can reach us at NetsiandaTL.Work@gmail.com.']],
  ['Using plusespot without an account', [
    'Anyone can browse events and music and open the page of an event, song, artist or Host.',
    'Without an account you can play up to 3 different songs on each device. After that, and to buy tickets, set reminders, follow artists, like songs, report something or post content, you need a free account.',
  ]],
  ['Your account', [
    'Give a real email address and keep your password to yourself.',
    'You are responsible for what happens under your account. Tell us if you think someone else is using it.',
  ]],
  ['Who may use plusespot', [
    'You must be 18 or older to buy tickets, sell tickets, pay for a boost or post content. Someone under 18 may use plusespot only with a parent or guardian, who then takes on these terms for them.',
    'By creating an account, buying a ticket or posting anything, you agree to these terms and to the Privacy page. If you do not agree, do not use plusespot.',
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
  ['What you give us permission to do with your content', [
    'You keep ownership of what you post. By posting it you allow plusespot, free of charge, to store it, show it, crop and resize it to fit our screens, and use it to promote the event, the song or plusespot itself, on plusespot and elsewhere, for as long as it is on plusespot and for a reasonable time after.',
    'You confirm that you have every right and permission needed to post it, including from the people, teams, brands and music that appear in it.',
  ]],
  ['Faith, belief and culture', [
    'plusespot is open to lawful events and music of every faith, belief and culture, and of none. We treat them alike. Showing an event or a song does not mean plusespot shares or supports its message.',
    'The Host or Artist alone is responsible for what their event or song says and does. plusespot is not responsible for any offence it may cause.',
    'We do not allow content that attacks, mocks or stirs up hatred against people because of their religion, belief or culture, and we remove it.',
    'A buyer who later objects to a lawful event on religious, moral or cultural grounds is refunded only under the refund rule shown for that event.',
  ]],
  ['Our right to refuse, remove and suspend', [
    'We may refuse, remove or hide any event, song or boost, cancel a listing, stop ticket sales, or suspend or close an account, where we reasonably believe it breaks these terms or the law, puts people at risk, or harms plusespot\'s good name. We tell you why where the law allows us to.',
    'Where we do so because of something you did, you are not owed compensation, and fees already paid to plusespot are not returned.',
  ]],
  ['Events', [
    'Each event has a start and an end date and time, set by the Host. An event shows to the public until it ends. After that only the Host, our Admins and people with tickets can see it.',
    'A Host can ask us to move an event\'s end later, up to 31 days after the start. The end only changes if we approve the request.',
  ]],
  ['Tickets', [
    'Tickets are sold by the Host of the event, not by plusespot. The Host is responsible for the event taking place as described.',
    'plusespot is the place where the ticket is sold and the money is collected for the Host. The agreement to hold the event is between you and the Host. plusespot does not organise, run, secure or insure any event, and is not responsible for an event being cancelled, moved, changed, late, unsafe or not as described: those claims are against the Host.',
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
  ['No cooling-off period for tickets', [
    'A ticket is for an event on a set date. For that reason the 7-day cooling-off right that the law gives for some online purchases does not apply to tickets, and the refund rules above apply instead. [Lawyer to confirm the exception in the Electronic Communications and Transactions Act.]',
  ]],
  ['Stalls for sellers', [
    'A Host may offer stalls at an event to people registered as sellers. The Host sets the price and decides who gets a stall; plusespot does not choose or check sellers.',
    'A seller applies, the Host answers, and an approved seller has 48 hours to pay, after which the stall goes back. A paid stall is a ticket, and the Tickets and Refunds sections apply to it. The seller pays the Host\'s price with no booking fee; plusespot keeps its usual share from the Host.',
    'Sellers are responsible for what they sell and for every permit, licence and certificate the law asks of them, including for food and for alcohol, and for their own tax. The Host is responsible for the venue\'s rules and for checking that sellers meet them.',
    'plusespot is not a party to what a seller sells at an event and is not responsible for those goods, for takings, or for loss or injury at a stall, as far as the law allows.',
    'A seller\'s contact number is shown only to Hosts the seller applies to.',
  ]],
  ['Boosts', ['A Host can pay to show an event first, marked Promoted, for 1, 3 or 7 days. A boost that has started is not refunded.']],
  ['Money: fees, payouts and what Hosts owe', [
    'plusespot\'s 5% of each ticket, the booking fee and the price of a boost are earned when the payment is made. They are not returned when a buyer cancels, when a Host removes an event, or when an account is closed, except where the Host cancels the event (see Refunds) or the law says otherwise.',
    'When a Host cancels an event, the full refund to every buyer is the Host\'s debt. The Host must pay plusespot whatever plusespot pays out for it, together with the card fees and costs plusespot carried.',
    'Ticket money is held by plusespot until the event ends. No Host is paid before their event ends. The Host\'s share (the ticket price less plusespot\'s 5%, and less any refunds) is then paid to the Host\'s bank account by Paystack Transfer: for a Host\'s first 2 events, 3 days after the event ends; after that, 80% between 1 and 3 hours after the event ends (plusespot sets the time) and the rest 3 days after. Bank processing times are extra.',
    'plusespot may hold an event\'s payout, or pause all of a Host\'s payouts, while it looks into complaints, possible fraud, a cancelled event or money the Host owes, and releases it once that is settled. A Host who cancels an event is paused until plusespot has spoken to them.',
    'If refunds, card disputes or a cancelled event mean a Host has received money that is owed back, the Host must repay it when asked, and plusespot may take it from that Host\'s later payouts. Where there are signs of fraud, plusespot may stop an event\'s ticket sales while it looks into them.',
    'plusespot sets aside part of its own 5% as a reserve for refunds and card disputes. This does not reduce what Hosts or buyers are paid.',
    'A Host is responsible for card disputes (chargebacks) on their ticket sales, for their own taxes, and for the licences, permits, safety and insurance their event needs.',
    'We may change our fees. A new fee applies only to tickets sold and boosts bought after we have shown it on plusespot for 30 days.',
    'All prices are in South African rand.',
  ]],
  ['Music', [
    'Songs are for listening on plusespot only. You may not download, record, copy or share a full song outside plusespot. The only part of a song you may share outside plusespot is its short video clip, using the Share button, and a link that opens the song on plusespot.',
    'Play counts, follower counts and monthly listeners are shown as numbers. They are a guide and may change.',
    'Artists get a gold tick at 1,000 monthly listeners (logged-in people who played their songs in the last 28 days), a platinum tick with 100,000 plays as well, and a diamond tick with 1,000,000 plays. A tick lasts while the artist keeps 1,000 or more monthly listeners. Ticks show how much an artist is listened to on plusespot; they do not confirm who an artist is.',
  ]],
  ['Reports and disputes', [
    'Anyone signed in can report an event or track. We look at every report and may take the item down.',
    'An Artist who posted the wrong track can file a dispute and gets a ticket number and an answer within 24 hours.',
  ]],
  ['Reminders and alerts', [
    'Reminders and alerts are a convenience. One that arrives late or not at all is not a reason for a refund or a claim.',
    'Alerts about new events and ticket sales are sent only if you switch them on, and you can switch them off at any time in My reminders.',
  ]],
  ['plusespot as it is', [
    'We work to keep plusespot running and correct, but we do not promise that it will always be available, free of faults, or that every listing is accurate. Listings are written by Hosts and Artists. Counts, percentages sold and rankings are guides.',
  ]],
  ['Limits on what plusespot is responsible for', [
    'PLEASE READ THIS PART CAREFULLY. IT LIMITS WHAT YOU CAN CLAIM FROM PLUSESPOT.',
    'As far as the law allows, plusespot, its owners and its staff are not liable for: anything that happens at, on the way to or because of an event; the acts or failures of a Host, an Artist, a venue, door staff or another user; loss of profit, income, data or opportunity; or any indirect loss.',
    'As far as the law allows, the most plusespot can be held liable for to any one person, for everything together, is the total of the fees plusespot itself kept from that person in the 12 months before the claim arose.',
    'You use plusespot and go to events at your own risk.',
    'Nothing in these terms limits liability for gross negligence or deliberate wrongdoing, or takes away a right the Consumer Protection Act, the Electronic Communications and Transactions Act or the Protection of Personal Information Act gives you and that cannot lawfully be limited.',
  ], { notice: true }],
  ['What Hosts and Artists must make good', [
    'If someone claims against plusespot because of your event, your song, your content, or your breach of these terms or of the law, you must cover plusespot\'s loss and reasonable legal costs from that claim. This applies to Hosts and Artists, who offer their events and music to the public through plusespot.',
  ], { notice: true }],
  ['Changes and ending', [
    'We may change these terms and will show the date of the latest version here. A change that matters is shown on plusespot for 14 days before it applies. Using plusespot after that means you accept it.',
    'You can stop using plusespot at any time and ask us to delete your account. We may close accounts that break these terms.',
  ]],
  ['Disputes and the law', [
    'These terms follow the law of South Africa.',
    'Tell us first: write to pulsespotcomplaints@gmail.com and give us 30 days to put it right. Most problems are solved this way.',
    'A dispute about an event itself is between the buyer and the Host. We may help the two sides talk, but we do not have to decide it.',
    'If it cannot be settled, the courts in Johannesburg have authority, and you agree that a Magistrate\'s Court may hear it whatever the amount. You may still use the consumer bodies the law provides, such as the National Consumer Commission.',
    'If one part of these terms cannot be enforced, the rest still stands. If we do not act on a breach at once, we have not given up the right to act later. These terms and the Privacy page are the whole agreement between you and plusespot. plusespot may pass its rights and duties to another business that takes over plusespot.',
  ]],
];

export const PRIVACY = [
  ['In short', ['We collect only what plusespot needs to work, we do not sell it, and you can ask to see or delete it. This page follows South Africa\'s Protection of Personal Information Act (POPIA).']],
  ['What we collect', [
    'Your email address and password (the password is stored scrambled; we cannot read it).',
    'Your name and role, if you add them to your profile. A Host\'s or Artist\'s name is shown publicly on what they post.',
    'What you post: events, tracks, video clips and audio.',
    'What you do: reminders you set, tickets you buy, refunds you ask for, artists and teams you follow, events and songs you like, the alerts you switched on, disputes and reports you send.',
    'If you are a Host: the names you give your door scanners, and which scanner checked in each ticket.',
    'If you register as a seller: your business or stall name, what you sell, a contact number, and the stalls you apply for.',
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
  ['Why the law allows us to use it', [
    'We use your information because we need it to give you what you asked for (your account, tickets, reminders); because the law requires it (for example, keeping payment records); because you agreed (alerts and phone notifications, which you can switch off); or because plusespot has a legitimate interest that does not override your rights: keeping plusespot and its users safe, preventing fraud and abuse, settling disputes and card claims, and understanding in general how plusespot is used so we can improve it.',
    'Totals and statistics that cannot be traced back to a person are not personal information, and plusespot may use and share them freely.',
  ]],
  ['Messages from plusespot', [
    'Messages about your own account, tickets, refunds and the events you asked to be reminded of are part of the service.',
    'Alerts about new events and ticket sales are sent only after you say yes, and stop when you switch them off in My reminders.',
    'As a plusespot user you may also hear from us about plusespot\'s own similar services. Every such message tells you how to stop them.',
  ]],
  ['When we share or keep information without asking again', [
    'When a law, a court or a regulator requires it; to report or stop fraud or a crime; to defend plusespot in a claim or a card dispute; and to a business that takes over plusespot, which must then keep to this page.',
    'After an account is deleted we keep what the law requires us to keep, such as payment and refund records, for as long as the law requires, and what we need to settle a dispute that is still open.',
  ]],
  ['Faith and belief', [
    'We do not ask for your religion or beliefs and do not keep a record of them. Tickets and reminders for an event of a faith are handled like any other and are not used to work out what you believe.',
  ]],
  ['Keeping it safe', [
    'We take reasonable steps to protect your information, and so do the companies that help us. No system is perfectly safe. If your information is exposed, we will tell you and the Information Regulator as the law requires.',
  ]],
  ['Who helps us run plusespot', [
    'Supabase stores accounts, content and files. GitHub hosts the app itself. Paystack takes payments and pays Hosts. [Email service] will send reminder emails.',
    'These companies may store data outside South Africa. By using plusespot you agree to that. [Confirm where, and the agreements in place, before launch.]',
  ]],
  ['What other people can see', [
    'Anyone can see live events and songs, and the name a Host or Artist posts under.',
    'Who you follow and which songs you like are private. An Artist sees how many followers they have, never who they are.',
    'A Host sees how many tickets were taken and each ticket\'s code and whether it was used, not who bought it.',
    'An artist\'s name shows on an event only after they accept the Host\'s invite.',
    'If you register as a seller and apply for a stall, the Host of that event sees your business name, what you sell and your contact number. Nobody else does, and Goers are not shown who is selling at an event.',
    'Admins can see content and reports in order to review them.',
  ]],
  ['How long we keep it', [
    'For as long as you have an account. Uploads that are never posted are deleted after about 2 days.',
    '[Retention periods for tickets and payment records to be confirmed.]',
  ]],
  ['Your choices', [
    'You can change your name and role in your profile, unfollow artists, unlike songs, and switch alerts and phone notifications off at any time.',
    'You can ask for a copy of your information, ask us to correct it, or ask us to delete your account, by writing to NetsiandaTL.Work@gmail.com.',
    'If you are unhappy with how we handle your information, you can complain to the Information Regulator of South Africa.',
  ]],
  ['Children', ['plusespot is not meant for children under 18 without a parent\'s or guardian\'s consent.']],
];

function page(title, sections, other) {
  const back = linkTo('#/', 'Back to Discover');
  back.className = 'text-link';
  // Parts that limit what a person can claim are boxed, so they cannot be missed.
  const blocks = sections.map(([heading, paragraphs, options]) => el('section', { class: `stack legal__section${options?.notice ? ' legal__section--notice' : ''}` }, [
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
