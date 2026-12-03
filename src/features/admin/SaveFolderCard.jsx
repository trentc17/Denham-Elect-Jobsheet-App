import { useEffect, useState } from 'react';
import { Section, Button, Notice } from '../../components/ui';
import { useToast } from '../../components/Toast';
import { folderPickerSupported, isIOS, getSaveFolder, chooseSaveFolder, clearSaveFolder } from '../../lib/saveFolder';

/** Settings → Saving PDFs: choose the folder on this device that PDFs are saved to. */
export default function SaveFolderCard() {
  const toast = useToast();
  const supported = folderPickerSupported();
  const [folder, setFolder] = useState(undefined);

  useEffect(() => { getSaveFolder().then(setFolder).catch(() => setFolder(null)); }, []);

  async function choose() {
    try {
      const h = await chooseSaveFolder();
      setFolder(h);
      toast.success(`PDFs will be saved to “${h.name}”.`);
    } catch (e) {
      if (e?.name !== 'AbortError') toast.error('That folder couldn’t be used. Try another one.');
    }
  }

  async function clear() {
    await clearSaveFolder();
    setFolder(null);
    toast.success('PDFs will go to your normal Downloads folder.');
  }

  return (
    <Section title="Saving PDFs" subtitle="Where job sheet PDFs are saved when you download them on this device.">
      {supported ? (
        <>
          <p className="small">
            {folder === undefined ? 'Checking…'
              : folder ? <>Saving to the folder <strong>“{folder.name}”</strong>.</>
                : <>No folder chosen – PDFs go to your normal <strong>Downloads</strong> folder.</>}
          </p>
          <div className="toolbar">
            <Button variant={folder ? 'secondary' : 'primary'} icon="file" onClick={choose}>{folder ? 'Change folder' : 'Choose folder'}</Button>
            {folder && <Button variant="ghost" onClick={clear}>Use Downloads instead</Button>}
          </div>
          <p className="muted small">For example, your office “Job Sheets” folder. The browser may ask you to allow access the first time you save each visit. This is set separately on each computer.</p>
        </>
      ) : isIOS() ? (
        <Notice tone="info" icon="file" title="On iPhone and iPad">
          When you download a PDF, the share sheet opens – tap <strong>Save to Files</strong> and pick the folder (for example iCloud Drive → Job Sheets). Your iPhone remembers the last folder you used. To choose a fixed folder that every PDF saves into, use Chrome or Edge on a computer.
        </Notice>
      ) : (
        <Notice tone="info" icon="file">
          This browser can't save straight into a chosen folder, so PDFs go to your Downloads folder (or it asks where to save each time, depending on the browser's settings). To pick a fixed folder, use Chrome or Edge on a computer.
        </Notice>
      )}
    </Section>
  );
}
