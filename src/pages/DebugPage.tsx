import { DbViewer, OcrBench } from '../components/debug.tsx';

export default function DebugPage() {
  return (
    <div style={{ maxWidth: 720 }}>
      <h1 className="page-title">Debug</h1>
      <OcrBench />
      <DbViewer />
    </div>
  );
}
