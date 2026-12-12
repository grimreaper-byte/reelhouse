import { h } from '../../dom.js';
import { api } from '../../api.js';
import { modal, toast, toastError } from '../../components.js';
import { state } from '../../state.js';

/**
 * Signs a TV in to your account (server/devicecodes.js). The TV (the Reelhouse app on a Fire TV or Vega OS TV, or
 * the Kodi add-on) shows a short code; TVs on the same network as this browser are listed here with their codes to
 * compare, and any TV's code can be typed. `onApproved` runs once one is approved (the TV signs in a moment later).
 */
export function tvSignInDialog({ onApproved } = {}) {
  const list = h('div.tv-waiting');
  const input = h('input.input.tv-code-input', {
    type: 'text', placeholder: 'ABC-123', maxLength: 9, autocomplete: 'off', autocapitalize: 'characters', spellcheck: false,
    'aria-label': 'The code on the TV',
  });
  let timer = null;
  let shown = '';
  const approve = async (body, device) => {
    const { tv } = await api.post('/api/me/tv-codes/approve', body);
    toast(`${tv.device || device} is signing in as ${state.me.user.username}`);
    await onApproved?.(tv);
  };
  const show = (tvs) => {
    const key = tvs.map((t) => t.id).join();
    if (key === shown) return;
    shown = key;
    list.replaceChildren(...(tvs.length
      ? tvs.map((t) => h('div.tv-waiting-row',
        h('div.tv-waiting-name', h('strong', t.device), h('span.hint', t.home ? 'On your home network' : 'On the same network as this browser')),
        h('div.pair-code.tv-waiting-code', t.code),
        h('button.btn.btn-primary.btn-sm', {
          type: 'button',
          onClick: async (e) => {
            const btn = e.currentTarget; // null once the click has been handled, after the await
            btn.disabled = true;
            try {
              await approve({ id: t.id }, t.device);
              dialog.close();
            } catch (err) {
              toastError(err);
              btn.disabled = false;
            }
          },
        }, 'Approve')))
      : [h('p.hint.tv-waiting-none', 'No TV on this network is waiting. On the TV, choose “Sign in with your phone”: its code shows here.')]));
  };
  const look = async () => {
    try {
      show((await api.get('/api/me/tv-codes')).tvs);
    } catch {
      // try again on the next look
    }
  };
  const dialog = modal({
    title: 'Sign in a TV',
    body: h('div',
      h('p.hint', 'Signs a TV in to your account: the Reelhouse app on a Fire TV, or Kodi with the Reelhouse add-on. On the TV, choose “Sign in with your phone”; it shows a code. Check the code matches before approving: the TV gets your libraries and watch history.'),
      list,
      h('form.tv-code-form', {
        onSubmit: async (e) => {
          e.preventDefault();
          if (!input.value.trim()) return input.focus();
          const btn = e.currentTarget.querySelector('button');
          btn.disabled = true;
          try {
            await approve({ code: input.value }, 'The TV');
            dialog.close();
          } catch (err) {
            toastError(err);
          } finally {
            btn.disabled = false;
          }
        },
      },
      h('label.hint', 'TV not listed (on another network)? Type its code:'),
      h('div.tv-code-row', input, h('button.btn', { type: 'submit' }, 'Approve'))),
    ),
    actions: [{ label: 'Close' }],
    onClose: () => clearInterval(timer),
  });
  show([]);
  void look();
  timer = setInterval(() => {
    if (!document.body.contains(dialog.el)) return clearInterval(timer);
    void look();
  }, 2000);
  return dialog;
}
