/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { PreparedOpenProject } from '../../utils/projectFile';
import { technicalMapStore } from '../../pbr/technicalMapStore';
import type { UseProjectLifecycleParams } from './types';

export function yieldPaintFrame(): Promise<void> {
  return new Promise(resolve => {
    if (typeof requestAnimationFrame === 'function') requestAnimationFrame(() => resolve());
    else setTimeout(resolve, 0);
  });
}

export function installNativeMaps(project: Pick<PreparedOpenProject, 'pbr16BitBuffers'>) {
  for (const [id, buf] of project.pbr16BitBuffers) {
    technicalMapStore.set(id, buf.width, buf.height, buf.channels, buf.bitDepth, buf.u16);
  }
}

type WorkspaceReader = UseProjectLifecycleParams['getWorkspaceTabsState'];

export function activeOwner(read: WorkspaceReader): string {
  return read?.()?.activeTabId || 'default';
}

// Capture before asynchronous work. Never mount a file or draft onto a different tab.
export function captureProjectOwner(read: WorkspaceReader) {
  const tabId = activeOwner(read);
  return { tabId, isCurrent: () => activeOwner(read) === tabId };
}
