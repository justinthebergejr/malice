import { issueUrl, reportText, systemName, type CrashReport } from '../core/crash/report';
import { copyText, openIssue } from '../core/platform/links';
import { Dialog } from './Dialog';

/** Shows the whole report before anything leaves the app; GitHub's own page sends it. */
export function CrashDialog({ crashes, version, onClose, notify }: {
  crashes: CrashReport[]; version: string | null; onClose: () => void; notify: (text: string) => void;
}) {
  const text = reportText(crashes, version, systemName(navigator.userAgent));
  return (
    <Dialog title="Malice had a problem last time" onClose={onClose} wide actions={<>
      <button type="button" className="button-tonal" onClick={onClose}>Discard</button>
      <button type="button" className="button-tonal" onClick={() => void copyText(text).then(() => notify('Report copied'), () => notify('Copy failed'))}>Copy</button>
      <button type="button" className="button-accent" onClick={() => void openIssue(issueUrl(text)).then(onClose, () => notify('Could not open GitHub'))}>Open on GitHub</button>
    </>}>
      <p className="dialog-detail">Reports on GitHub are public. This is everything it contains.</p>
      <pre className="crash-report" tabIndex={0}>{text}</pre>
    </Dialog>
  );
}
