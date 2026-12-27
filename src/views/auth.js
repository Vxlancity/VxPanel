'use strict';

const { renderAuth } = require('./layout');
const { esc, field, csrfField, alertBox, icon } = require('./ui');

function loginPage(ctx, { values = {}, error = '' } = {}) {
  const allowRegistration = ctx.settings.allowRegistration;
  const body = `
    ${error ? alertBox('error', error) : ''}
    <form class="form" method="post" action="/login" novalidate>
      ${csrfField(ctx.csrf)}
      ${field({ label: 'E-mail address', name: 'email', type: 'email', value: values.email || '', required: true, autocomplete: 'username', placeholder: 'you@example.com' })}
      ${field({ label: 'Password', name: 'password', type: 'password', required: true, autocomplete: 'current-password', placeholder: 'Your password' })}
      <button class="btn btn-primary btn-block" type="submit">Sign in ${icon('arrow')}</button>
    </form>
    <div class="auth-links">
      ${allowRegistration ? `<p>No account yet? <a href="/register">Create one</a></p>` : '<p class="dim">Registration is closed. An owner or admin can create an account for you.</p>'}
      <p class="dim">Forgot your password? Ask an owner or admin to reset it in Users.</p>
    </div>`;

  return renderAuth(ctx, {
    title: 'Sign in',
    kicker: '01 / Sign in',
    heading: 'Welcome back',
    sub: 'Sign in with your panel account.',
    body,
  });
}

function registerPage(ctx, { values = {}, errors = {} } = {}) {
  const body = `
    <form class="form" method="post" action="/register" novalidate>
      ${csrfField(ctx.csrf)}
      ${field({ label: 'Display name', name: 'name', value: values.name || '', required: true, autocomplete: 'name', placeholder: 'Alex Example', maxlength: 80, error: errors.name || '' })}
      ${field({ label: 'E-mail address', name: 'email', type: 'email', value: values.email || '', required: true, autocomplete: 'email', placeholder: 'you@example.com', error: errors.email || '' })}
      ${field({ label: 'Password', name: 'password', type: 'password', required: true, autocomplete: 'new-password', hint: 'At least 10 characters.', minlength: 10, maxlength: 200, error: errors.password || '' })}
      ${field({ label: 'Repeat password', name: 'password2', type: 'password', required: true, autocomplete: 'new-password', error: errors.password2 || '' })}
      <button class="btn btn-primary btn-block" type="submit">Create account ${icon('arrow')}</button>
    </form>
    <div class="auth-links">
      <p>Already have an account? <a href="/login">Sign in</a></p>
      <p class="dim">New accounts get the Member role. An owner or admin can raise your access.</p>
    </div>`;

  return renderAuth(ctx, {
    title: 'Create account',
    kicker: '02 / Registration',
    heading: 'Create your account',
    sub: 'Open registration is enabled on this panel.',
    body,
  });
}

module.exports = { loginPage, registerPage, esc };
