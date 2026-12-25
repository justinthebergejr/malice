import { useState } from 'react';
import { copyText } from '../core/platform/links';
import { showTogether, together, useTogetherStore } from '../features/together/useTogether';
import { Dialog } from './Dialog';

type Step = 'start' | 'invite' | 'join' | 'reply';

/** Connects two apps with an invite and a reply, sent however the people like. */
export function TogetherDialog({ notify }: { notify: (text: string) => void }) {
  const { view } = useTogetherStore();
  const [step, setStep] = useState<Step>('start');
  const [code, setCode] = useState('');
  const [pasted, setPasted] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = (work: () => Promise<void>) => {
    setBusy(true); setError(null);
    work().catch((failure: unknown) => setError(failure instanceof Error ? failure.message : 'Could not connect')).finally(() => setBusy(false));
  };
  const invite = () => run(async () => { setCode(await together.createInvite()); setPasted(''); setStep('invite'); });
  const copy = () => void copyText(code).then(() => notify('Copied'), () => notify('Copy failed'));
  const close = () => showTogether(false);
  const leave = () => { together.leave(); setStep('start'); setCode(''); setPasted(''); };
  const connected = view.people > 0;
  const paste = (label: string) => (
    <label className="field">{label}
      <textarea className="settings-input together-code" rows={3} value={pasted} spellCheck={false} onChange={(event) => setPasted(event.target.value)} />
    </label>
  );
  const own = (label: string) => (
    <label className="field">{label}
      <textarea className="settings-input together-code" rows={3} value={code} readOnly onFocus={(event) => event.target.select()} />
    </label>
  );
  const status = view.role === 'guest' ? (connected ? 'Following the host' : null)
    : view.role === 'host' && connected ? `${view.people} listening with you` : null;

  return (
    <Dialog title="Listen together" onClose={close} busy={busy} wide
      onSubmit={() => {
        if (step === 'join') run(async () => { setCode(await together.join(pasted)); setPasted(''); setStep('reply'); });
        if (step === 'invite') run(async () => { await together.acceptReply(pasted); setStep('start'); setCode(''); setPasted(''); });
      }}
      actions={<>
        {view.role && <button type="button" className="button-tonal" onClick={leave}>Leave</button>}
        {step === 'invite' && <><button type="button" className="button-tonal" onClick={copy}>Copy invite</button>
          <button type="submit" className="button-accent" disabled={busy || !pasted.trim()}>Connect</button></>}
        {step === 'join' && <><button type="button" className="button-tonal" onClick={() => setStep('start')}>Back</button>
          <button type="submit" className="button-accent" disabled={busy || !pasted.trim()}>Join</button></>}
        {step === 'reply' && !connected && <button type="button" className="button-accent" onClick={copy}>Copy reply</button>}
        {(step === 'start' || (step === 'reply' && connected)) && <button type="button" className={view.role ? 'button-accent' : 'button-tonal'} onClick={close}>Close</button>}
      </>}>
      {status && <p className="dialog-detail" role="status">{status}</p>}
      {step === 'start' && view.role !== 'guest' && <>
        <div className="together-choices">
          <button type="button" className="button-accent" disabled={busy} onClick={invite}>{view.role === 'host' ? 'Invite another' : 'Invite someone'}</button>
          {!view.role && <button type="button" className="button-tonal" onClick={() => { setError(null); setStep('join'); }}>Join with an invite</button>}
        </div>
        {!view.role && <p className="dialog-detail">You connect directly, so the other person can see your IP address.</p>}
      </>}
      {step === 'invite' && <>{own('1. Send this invite')}{paste('2. Paste their reply')}</>}
      {step === 'join' && paste('Paste the invite')}
      {step === 'reply' && !connected && own(view.role ? 'Send this reply back, then wait' : 'The invite ended')}
      {error && <p className="settings-error" role="alert">{error}</p>}
    </Dialog>
  );
}
