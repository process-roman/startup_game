// Real projects and orders only live here. No influence on match decisions.
window.Community = (() => {
  'use strict';
  const safe = (s) => String(s).replace(/[<>"'&]/g, (c) => '&#' + c.charCodeAt(0) + ';');
  const usd = (n) => '$' + (n / 100).toFixed(n % 100 ? 2 : 0);
  const when = (t) => new Date(t).toISOString().slice(0, 16).replace('T', ' ') + ' UTC';
  const link = (c) =>
    `<a target="_blank" rel="noopener noreferrer nofollow ugc" href="${safe(c.url)}">${safe(c.name)} →</a>`;
  const submit = (s) => `<button class="btn">${s}</button>`;
  const input = (name, label, min, max, type = 'text') =>
    `<label>${label}<input required type="${type}" name="${name}" minlength="${min}" maxlength="${max}"></label>`;
  let info = null,
    timer;
  const $ = (id) => document.getElementById(id);

  async function api(data, service = 'founders') {
    const response = await fetch('/api/' + service, {
      method: 'POST',
      credentials: service === 'playtest' ? 'omit' : 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
    if (!response.headers.get('Content-Type')?.includes('application/json'))
      throw Error('Start the game server with node serve.js to connect.');
    const json = await response.json();
    if (!response.ok) throw Error(json.error);
    return json;
  }

  function notify(message) {
    clearTimeout(timer);
    $('notice').textContent = message;
    $('notice').hidden = false;
    timer = setTimeout(() => ($('notice').hidden = true), 5500);
  }

  function selectedSkin() {
    try {
      return localStorage.getItem('mf:skin') || '';
    } catch {
      return '';
    }
  }

  const skin = () => info?.pack ? selectedSkin() : '';
  const needsSkin = () => !info && !!selectedSkin();

  async function refresh() {
    info = await api({ action: 'home' });
    return info;
  }

  async function home(el) {
    try {
      const { banner, spotlight } = await refresh();
      if (!el.isConnected) return;
      const expires = [banner?.ends, spotlight?.ends].filter(Boolean);
      const next = Math.min(...expires, Date.now() + 60000);
      setTimeout(
        () => {
          if (el.isConnected) home(el);
        },
        Math.max(1500, next - Date.now())
      );
      el.innerHTML = [
        banner &&
          `<aside class="sponsor"><b class="label">Sponsored</b> ${link(banner)} ${safe(banner.text)}</aside>`,
        spotlight &&
          `<aside class="feature"><b class="label">Featured reviewer · earned</b> ${link(spotlight)} ${safe(spotlight.description)}<small>Until ${when(spotlight.ends)}</small></aside>`,
      ]
        .filter(Boolean)
        .join('');
    } catch {
      /* Solo play is available on static hosts. */
    }
  }

  function results(o) {
    if (!o.replies) return '';
    const replies = o.replies
      .map(
        (r, i) =>
          '<p class="quote"><b>Builder ' + (i + 1) + ' · ' + safe(r.topic) + '</b><br>' + safe(r.text) + '</p>'
      )
      .join('');
    const intro = '<b>' + o.replies.length + '/5 approved responses</b>';
    if (!o.summary) return intro + replies;
    const counts = o.summary.map((t) => safe(t.topic) + ' ' + t.count + '/5').join(' · ');
    const f = o.followup;
    const question =
      f && f.status !== 'rejected'
        ? '<b>Private follow-up · ' +
          f.status +
          '</b><p>' +
          safe(f.question) +
          '</p>' +
          (f.answer ? '<p class="quote">' + safe(f.answer) + '</p>' : '<small>Replies are optional.</small>')
        : `<form data-action="followup">
        ${f ? '<small>Previous question declined. Please revise.</small>' : ''}
        <input type="hidden" name="brief" value="${o.id}">
        <label>Ask one reviewer a private question<select name="reply">
          ${o.replies.map((r, i) => '<option value="' + r.id + '">Builder ' + (i + 1) + ' · ' + safe(r.topic) + '</option>').join('')}
        </select></label>
        <label>Follow-up<textarea required name="question" minlength="10" maxlength="400"></textarea></label>
        <small>One screened question per panel. An answer is optional.</small>
        ${submit('Send for review')}</form>`;
    return intro + '<p><b>Main issues reported</b><br>' + counts + '</p>' + replies + question;
  }

  function followup(r) {
    if (!r.question) return '';
    return `<div class="seg-block"><b>Private follow-up from ${safe(r.name)}</b>
       <p>${safe(r.question)}</p>
       ${
         r.answer
           ? '<p class="quote">' + safe(r.answer) + '</p>'
           : `<form data-action="answer"><input type="hidden" name="reply" value="${r.id}">
            <label>Optional private answer<textarea name="answer" required minlength="10" maxlength="1500"></textarea></label>
            <small>You already earned your feature. Only the buyer and moderator can read this answer.</small>
            ${submit('Reply privately')}</form>`
       }
       </div>`;
  }

  function orders(d) {
    if (!d.orders.length && !d.earned.length) return '';
    return `<section class="card"><h2>Requests & visibility</h2>
      ${d.orders
        .map(
          (o) => `<div class="seg-block">
        <b>#${o.id} · ${d.products[o.kind]} · ${usd(o.price)}</b>
        ${o.text ? '<p>' + safe(o.text) + '</p>' : ''}
        <span>${o.status}${o.starts ? ' · ' + when(o.starts) + ' – ' + when(o.ends) : ''}</span>
        ${
          o.status === 'approved'
            ? d.stripe
              ? '<button class="btn" data-pay="' + o.id + '">Continue to checkout</button>'
              : '<p>Manual invoicing. ' +
                (d.contact
                  ? 'Contact ' + safe(d.contact) + ' with your request number.'
                  : 'Online payment is unavailable. The operator must arrange and verify payment.') +
                '</p>'
            : ''
        }
        ${results(o)}
      </div>`
        )
        .join('')}
      ${d.earned.map((r) => `<div class="seg-block">Review · ${r.status}${r.starts ? ' · Homepage from ' + when(r.starts) + ' to ' + when(r.ends) : ''} · ${safe(r.name)}${followup(r)}</div>`).join('')}
    </section>`;
  }

  function studio(d) {
    const ordered = d.orders.some((o) => o.kind === 'studio' && o.status !== 'rejected');
    return `<section class="card"><h2>Founding Collection · ${usd(d.prices.studio)}</h2>
      <p>One purchase. Ocean and plum headquarters, matching fleets and yearbook colors. All upgrades and gameplay stay free.</p>
      <div class="row">${['Coral', 'Ocean', 'Plum'].map((s, i) => `<button class="chip" data-skin="${i ? s.toLowerCase() : ''}" aria-pressed="${(skin() || 'coral') === s.toLowerCase()}" ${i && !d.pack ? 'disabled' : ''}><i class="dot" style="background:${['#ed5e38', '#488fdf', '#b461b9'][i]}"></i> ${s}</button>`).join('')}</div>
      ${ordered ? '' : `<form data-action="order"><input type="hidden" name="kind" value="studio">${submit('Request collection')}</form>`}
    </section>`;
  }

  function profile(d) {
    return `<section class="card"><h2>Your project</h2>
      ${d.card ? '<b>' + safe(d.card.name) + ' · ' + safe(d.card.status) + '</b>' : ''}
      <p>List one project for free. Only approved cards are public. Your fictional companies are separate.</p>
      ${
        !d.card || d.card.status === 'rejected'
          ? `<form data-action="card">
        ${input('name', 'Project name', 2, 42)}${input('url', 'Public HTTPS link', 10, 300, 'url')}
        ${input('description', 'What are you building?', 10, 140)}${submit('Submit for review')}
      </form>`
          : ''
      }</section>`;
  }

  function promote(d) {
    const allowed = d.card?.status === 'approved';
    const lock = '<p class="note">An approved project unlocks requests.</p>';
    return `<section class="card"><h2>Research package · ${usd(d.prices.research)}</h2>
      <p>Get five screened replies about your software or idea, a breakdown of the issues and one private follow-up question. Only you and the moderator see the feedback. This small sample is qualitative.</p>
      ${
        allowed
          ? `<form data-action="order">
        <input type="hidden" name="kind" value="research">
        ${input('audience', 'Who should answer?', 3, 90)}
        <label>Question<textarea required name="text" minlength="20" maxlength="400" placeholder="What would stop you from trying this tool?"></textarea></label>
        ${submit('Request a panel')}
      </form>`
          : lock
      }
    </section>
    <section class="card"><h2>Sponsor the homepage</h2>
      <p>One labeled banner for all visitors. ${usd(d.prices.daily)} per day or ${usd(d.prices.weekly)} for seven days. Starts at midnight UTC. Dates are reserved after review and go live after payment.</p>
      ${d.calendar.map((b) => `<small>Reserved · ${when(b.starts)} – ${when(b.ends)}</small>`).join('')}
      ${
        allowed
          ? `<form data-action="order">
        <select name="kind" aria-label="Duration"><option value="daily">One day</option><option value="weekly">One week</option></select>
        <label>Starts at least 24 hours from now<input type="date" name="day" required></label>
        ${input('text', 'Banner message', 6, 85)}${submit('Request dates')}
      </form>`
          : lock
      }</section>`;
  }

  async function render(el, paidId) {
    el.innerHTML = '<p>Opening Demo Day…</p>';
    try {
      if (paidId) {
        const result = await api({ action: 'verify', id: paidId });
        notify(result.message || 'Use checkout to finish payment.');
      }
      const d = await refresh();
      if (!el.isConnected) return;
      el.innerHTML = `<div class="stack-lg">
        <div class="intro-head"><span class="label">Founder community</span><h1>Demo Day</h1>
        <p>Review a real project and earn a 24-hour homepage feature for your business. Each approved review gets the next free day. Critical feedback is welcome. No cash payouts or match bonuses.</p>
        <p class="note">This browser cookie identifies your account. Keep it to access purchases and replies. Requests do not charge you. Check back here for review and payment status.</p></div>
        <div class="columns"><div class="stack-lg">${profile(d)}${orders(d)}
          <details class="card"><summary>Back up or restore your account</summary>
            <p class="small">Keep a private recovery code before paying. It gives access to projects, rooms and purchases. Solo saves stay on this device.</p>
            <button class="btn btn-quiet" id="backup">Generate replacement code</button>
            <input type="text" id="backupCode" aria-label="Private recovery code" hidden readonly>
            <form id="restore"><label>Use a saved code once on a new browser<input type="password" name="code" autocomplete="off" required minlength="64" maxlength="64"></label>
            <button class="btn">Restore access</button></form>
          </details>
          <section class="card"><h2>Open research</h2>
          ${
            d.briefs
              .map(
                (b) => `<div class="seg-block"><b>${link(b)} · ${safe(b.audience)}</b><p>${safe(b.text)}</p>
            ${
              d.card?.status === 'approved'
                ? `<form data-action="reply">
              <input type="hidden" name="brief" value="${b.id}">
              <label>Main point of friction<select name="topic">${d.topics.map((t) => '<option>' + safe(t) + '</option>').join('')}</select></label>
              <label>Describe what you tried and one specific improvement<textarea name="text" minlength="60" maxlength="1500" required></textarea></label>
              <label><input type="checkbox" name="consent" required> I fit the audience and agree to share this reply privately, receive one optional follow-up and feature my project publicly.</label>
              ${submit('Submit review')}</form>`
                : 'Get your card approved to review.'
            }</div>`
              )
              .join('') || '<p>No open briefs right now.</p>'
          }
          </section>${studio(d)}
        </div><div class="stack-lg">${promote(d)}
          <section class="card"><h2>Meet the founders</h2>
          ${d.directory.map((c) => '<div class="seg-block">' + link(c) + '<p>' + safe(c.description) + '</p></div>').join('') || 'Be the first to list a project.'}
          </section>
        </div></div></div>`;
      $('backup').onclick = async () => {
        try {
          const { recovery } = await api({ action: 'backup' }, 'account');
          $('backupCode').hidden = false;
          $('backupCode').value = recovery;
          $('backupCode').select();
        } catch (e) {
          notify(e.message);
        }
      };
      $('restore').onsubmit = async (e) => {
        e.preventDefault();
        try {
          const r = await api({ action: 'restore', code: new FormData(e.target).get('code') }, 'account');
          notify(r.message);
          await render(el);
        } catch (e) {
          notify(e.message);
        }
      };
      el.querySelectorAll('form[data-action]').forEach(
        (f) =>
          (f.onsubmit = async (e) => {
            e.preventDefault();
            const values = Object.fromEntries(new FormData(f));
            f.querySelector('button').disabled = true;
            try {
              await api({ ...values, action: f.dataset.action, consent: values.consent === 'on' });
              notify('Submitted. See your status on Demo Day.');
              await render(el);
            } catch (err) {
              notify(err.message);
              f.querySelector('button').disabled = false;
            }
          })
      );
      el.querySelectorAll('[data-skin]').forEach(
        (b) =>
          (b.onclick = () => {
            localStorage.setItem('mf:skin', b.dataset.skin);
            render(el);
          })
      );
      el.querySelectorAll('[data-pay]').forEach(
        (b) =>
          (b.onclick = async () => {
            b.disabled = true;
            try {
              const r = await api({ action: 'checkout', id: b.dataset.pay });
              if (r.url) location.assign(r.url);
              else {
                notify(r.message);
                await render(el);
              }
            } catch (e) {
              notify(e.message);
              b.disabled = false;
            }
          })
      );
    } catch (e) {
      el.textContent = e.message + ' Open Demo Day again to retry.';
    }
  }
  return { api, home, render, refresh, skin, needsSkin, notify };
})();
