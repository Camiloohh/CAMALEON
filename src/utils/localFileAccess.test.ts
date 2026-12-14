import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isCamaleonProjectFileName,
  isFileSystemAccessSupported,
  LocalFileHandle,
  pickOpenLocalProjectOrPsd,
  pickSaveLocalProjectHandle,
  stripProjectFileExtension,
  writeBlobToLocalFileHandle,
} from './localFileAccess';

function createMockHandle(
  name: string,
  options: {
    permission?: 'granted' | 'denied' | 'prompt';
    requestResult?: 'granted' | 'denied';
    failOnWrite?: boolean;
    fileBytes?: Uint8Array;
  } = {}
): { handle: LocalFileHandle; written: unknown[]; closed: boolean } {
  const written: unknown[] = [];
  let closed = false;
  const handle: LocalFileHandle = {
    kind: 'file',
    name,
    getFile: async () => new File([new Uint8Array(options.fileBytes ?? [1, 2, 3])], name),
    createWritable: async () => ({
      write: async (data: unknown) => {
        if (options.failOnWrite) throw new Error('disk write failed');
        written.push(data);
      },
      close: async () => {
        closed = true;
      },
    }),
    queryPermission: async () => options.permission ?? 'granted',
    requestPermission: async () => options.requestResult ?? 'granted',
  };
  return {
    handle,
    written,
    get closed() {
      return closed;
    },
  };
}

test('isFileSystemAccessSupported detects open & save picker functions', () => {
  assert.equal(isFileSystemAccessSupported(undefined), false);
  assert.equal(isFileSystemAccessSupported({}), false);
  assert.equal(
    isFileSystemAccessSupported({ showOpenFilePicker: async () => [] }),
    false
  );
  assert.equal(
    isFileSystemAccessSupported({
      showOpenFilePicker: async () => [],
      showSaveFilePicker: async () => createMockHandle('a.cami').handle,
    }),
    true
  );
});

test('isCamaleonProjectFileName and stripProjectFileExtension handle .cami, .camaleon, and .psd', () => {
  assert.equal(isCamaleonProjectFileName('Proyecto.cami'), true);
  assert.equal(isCamaleonProjectFileName('Proyecto.CAMALEON'), true);
  assert.equal(isCamaleonProjectFileName('cliente.psd'), false);
  assert.equal(stripProjectFileExtension('Banner Final.cami'), 'Banner Final');
  assert.equal(stripProjectFileExtension('Arte.psd'), 'Arte');
  assert.equal(stripProjectFileExtension('.cami'), 'proyecto');
});

test('pickOpenLocalProjectOrPsd keeps handle for .cami but omits handle for .psd', async () => {
  const camiMock = createMockHandle('diseno.cami').handle;
  const psdMock = createMockHandle('cliente.psd').handle;

  const camiRes = await pickOpenLocalProjectOrPsd({
    showOpenFilePicker: async () => [camiMock],
  });
  assert.equal(camiRes.status, 'ok');
  if (camiRes.status === 'ok') {
    assert.equal(camiRes.file.name, 'diseno.cami');
    assert.equal(camiRes.handle, camiMock);
  }

  const psdRes = await pickOpenLocalProjectOrPsd({
    showOpenFilePicker: async () => [psdMock],
  });
  assert.equal(psdRes.status, 'ok');
  if (psdRes.status === 'ok') {
    assert.equal(psdRes.file.name, 'cliente.psd');
    assert.equal(psdRes.handle, null);
  }
});

test('pickSaveLocalProjectHandle maps AbortError to cancelled and SecurityError to unsupported', async () => {
  const aborted = await pickSaveLocalProjectHandle('Mi Proyecto', {
    showSaveFilePicker: async () => {
      throw new DOMException('cancelled', 'AbortError');
    },
  });
  assert.deepEqual(aborted, { status: 'cancelled' });

  const blocked = await pickSaveLocalProjectHandle('Mi Proyecto', {
    showSaveFilePicker: async () => {
      throw new DOMException('blocked in cross-origin iframe', 'SecurityError');
    },
  });
  assert.deepEqual(blocked, { status: 'unsupported' });

  const mock = createMockHandle('Mi_Proyecto.cami').handle;
  const ok = await pickSaveLocalProjectHandle('Mi Proyecto', {
    showSaveFilePicker: async () => mock,
  });
  assert.equal(ok.status, 'ok');
  if (ok.status === 'ok') {
    assert.equal(ok.handle.name, 'Mi_Proyecto.cami');
  }
});

test('writeBlobToLocalFileHandle writes and closes stream, and handles permission denial', async () => {
  const writableRecords: unknown[] = [];
  let wasClosed = false;
  const grantedHandle: LocalFileHandle = {
    kind: 'file',
    name: 'doc.cami',
    getFile: async () => new File([], 'doc.cami'),
    createWritable: async () => ({
      write: async data => {
        writableRecords.push(data);
      },
      close: async () => {
        wasClosed = true;
      },
    }),
    queryPermission: async () => 'granted',
  };

  const blob = new Blob(['cami-bytes'], { type: 'application/zip' });
  const okRes = await writeBlobToLocalFileHandle(grantedHandle, blob);
  assert.equal(okRes, 'ok');
  assert.equal(writableRecords.length, 1);
  assert.equal(wasClosed, true);

  const deniedHandle = createMockHandle('doc.cami', {
    permission: 'prompt',
    requestResult: 'denied',
  }).handle;
  assert.equal(await writeBlobToLocalFileHandle(deniedHandle, blob), 'permission-denied');
});
