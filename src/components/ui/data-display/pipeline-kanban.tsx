"use client";

import { PipelineKanban as ScopedPipelineKanban } from "../../../../packages/ui/src/data-display/pipeline-kanban";

/**
 * @deprecated Importing PipelineKanban from '@abeta.dev/react-libs' is deprecated. Migrate to '@abeta.dev/talent'.
 */
const PipelineKanban = ScopedPipelineKanban;

export { PipelineKanban };
export type {
  PipelineKanbanProps,
  KanbanCardItem,
  KanbanColumn,
} from "../../../../packages/ui/src/data-display/pipeline-kanban";
