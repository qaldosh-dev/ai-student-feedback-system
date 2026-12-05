import { useEffect, useRef } from 'react';
import exportControls from '../assets/schedule-export-controls.png';

export default function ScheduleUploadGuide() {
  const guide = useRef<HTMLDetailsElement>(null);

  useEffect(() => {
    const element = guide.current;
    if (!element) return;
    const desktop = window.matchMedia('(min-width: 980px)');
    const update = () => { element.open = desktop.matches; };
    update();
    desktop.addEventListener('change', update);
    return () => desktop.removeEventListener('change', update);
  }, []);

  return <details ref={guide} className="schedule-upload-guide">
    <summary>How to get your schedule PDF</summary>
    <div className="schedule-guide-content">
      <img src={exportControls} width={175} height={118}
        alt="Course Schedule controls. Step 1 checks Details, step 2 clicks Print." />
      <ol>
        <li>Open <strong>Course Schedule</strong> in the Student Portal and tick <strong>Details</strong>.</li>
        <li>Click <strong>Print</strong>, then choose <strong>Save as PDF</strong> in the print dialog.</li>
        <li>Upload the saved PDF here.</li>
      </ol>
    </div>
  </details>;
}
