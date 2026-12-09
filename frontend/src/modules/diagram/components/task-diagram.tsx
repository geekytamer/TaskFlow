'use client';

import React, { useCallback, useEffect, useState } from 'react';
import ReactFlow, {
  Controls,
  Background,
  applyNodeChanges,
  applyEdgeChanges,
  Node,
  Edge,
  NodeChange,
  EdgeChange,
  Connection,
  addEdge,
  MiniMap,
} from 'reactflow';
import 'reactflow/dist/style.css';
import { getTasks } from '@/services/projectService';
import type { Task } from '@/modules/projects/types';
import { taskStatuses } from '@/modules/projects/types';
import TaskNode from './task-node';
import { useCompany } from '@/context/company-context';
import { Skeleton } from '@/components/ui/skeleton';
import { useSeesAllProjects } from '@/modules/projects/lib/access';
import { useCompanyScope } from '@/context/company-scope-context';
import { useCompanyAccess } from '@/modules/groups/hooks/use-company-access';
import { diagramTasks } from '../lib/diagram-tasks';

const nodeTypes = {
  taskNode: TaskNode,
};

type TaskNodeData = Task & { parentTitle?: string };

const getNodesAndEdges = (companyTasks: Task[]) => {
  const initialNodes: Node<Task>[] = [];
  const initialEdges: Edge[] = [];
  const taskMap = new Map(companyTasks.map((t) => [t.id, t]));

  // One column per status, in the order statuses run.
  const statusColumns: Record<string, number> = Object.fromEntries(taskStatuses.map((s, i) => [s, i]));
  const tasksByStatus: Record<string, Task[]> = Object.fromEntries(taskStatuses.map((s) => [s, [] as Task[]]));

  companyTasks.forEach(task => {
    if (task.status in tasksByStatus) {
      tasksByStatus[task.status].push(task);
    }
    if (task.dependencies) {
      task.dependencies.forEach(depId => {
        initialEdges.push({
          id: `dep-${depId}-${task.id}`,
          source: depId,
          target: task.id,
          animated: true,
          type: 'smoothstep',
          style: { stroke: 'hsl(var(--primary))', strokeWidth: 2 },
        });
      });
    }
    if (task.parentTaskId) {
      initialEdges.push({
        id: `parent-${task.parentTaskId}-${task.id}`,
        source: task.parentTaskId,
        target: task.id,
        animated: false,
        type: 'smoothstep',
        style: { stroke: 'hsl(var(--muted-foreground))', strokeWidth: 2, strokeDasharray: '4 2' },
      });
    }
  });

  taskStatuses.forEach(status => {
    tasksByStatus[status].forEach((task, index) => {
      const parentTitle = task.parentTaskId ? taskMap.get(task.parentTaskId)?.title : undefined;
      initialNodes.push({
        id: task.id,
        type: 'taskNode',
        position: { x: statusColumns[status] * 350, y: index * 150 + 50 },
        data: { ...task, parentTitle } as TaskNodeData,
        draggable: true,
      });
    });
  });

  return { initialNodes, initialEdges };
};


export function TaskDiagram() {
  const { selectedCompany, currentUser, projects } = useCompany();
  const seesAllProjects = useSeesAllProjects();
  // A group open whole: one diagram of the group's work, each project read by its own company's rules.
  const { inTree, companyIds } = useCompanyScope();
  const { accessOf } = useCompanyAccess();
  const seesAllIn = useCallback(
    (companyId: string) => (inTree ? accessOf(companyId).can('projects.view', { scope: 'company' }) : seesAllProjects),
    [inTree, accessOf, seesAllProjects],
  );
  const viewKey = inTree ? companyIds.join(',') : selectedCompany?.id ?? '';
  const [nodes, setNodes] = useState<Node<Task>[]>([]);
  const [edges, setEdges] = useState<Edge[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let current = true;
    async function loadTasks() {
      if (!viewKey || !currentUser) return;
      setLoading(true);
      const allTasks = await getTasks();
      if (!current) return;
      const shown = diagramTasks(allTasks, projects, viewKey.split(','), currentUser.id, seesAllIn);
      const { initialNodes, initialEdges } = getNodesAndEdges(shown);
      setNodes(initialNodes);
      setEdges(initialEdges);
      setLoading(false);
    }
    loadTasks();
    return () => { current = false; };
  }, [viewKey, currentUser, projects, seesAllIn]);

  const onNodesChange = useCallback(
    (changes: NodeChange[]) => setNodes((nds) => applyNodeChanges(changes, nds)),
    [setNodes]
  );
  const onEdgesChange = useCallback(
    (changes: EdgeChange[]) => setEdges((eds) => applyEdgeChanges(changes, eds)),
    [setEdges]
  );
  const onConnect = useCallback(
    (params: Connection) => setEdges((eds) => addEdge({ ...params, animated: true, style: { stroke: 'hsl(var(--primary))' } }, eds)),
    [setEdges]
  );
  
  if (loading) {
    return <Skeleton className="absolute inset-0" />;
  }

  return (
    <div className="absolute inset-0">
      <ReactFlow
        nodes={nodes}
        edges={edges}
        onNodesChange={onNodesChange}
        onEdgesChange={onEdgesChange}
        onConnect={onConnect}
        nodeTypes={nodeTypes}
        fitView
        className="bg-background rounded-lg"
      >
        <Controls />
        <MiniMap nodeStrokeWidth={3} zoomable pannable />
        <Background gap={16} size={1} />
      </ReactFlow>
    </div>
  );
}
