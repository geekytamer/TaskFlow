'use client';

import * as React from 'react';
import { CreateProjectSheet } from '@/modules/projects/components/create-project-sheet';
import { ProjectFromTemplateSheet } from '@/modules/projects/components/project-from-template-sheet';
import { ActivityFeed } from '@/modules/operations/components/activity-feed';
import { TaskList } from '@/modules/projects/components/task-list';
import { ProjectList } from '@/modules/projects/components/project-list';
import { useAuthGuard } from '@/hooks/use-auth-guard';
import { useI18n } from '@/context/i18n-context';
import { usePermissions } from '@/context/permissions-context';
import { ScopeBar } from '@/modules/groups/components/scope-bar';
import { useCompanyScope } from '@/context/company-scope-context';
import { CreateInCompany } from '@/modules/groups/components/company-picker';
import { ClosedCompanies } from './closed-companies';
import { WorkInGroupNotice } from '@/modules/groups/components/work-in-group-notice';

export function ProjectsPage() {
  const { user } = useAuthGuard();
  const { t } = useI18n();
  const { inTree } = useCompanyScope();
  const canCreateProjects = usePermissions().can('projects.create');

  return (
    <div className="flex h-full flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-3xl font-bold font-headline">{t('projects.title')}</h1>
          <p className="text-muted-foreground">
            {t('projects.subtitle')}
          </p>
        </div>
        <div className="flex max-w-full flex-wrap items-center gap-2">
          <ScopeBar className="max-w-full flex-wrap" />
          {/* A whole group: asks which company the project goes to, among those that allow it. */}
          {user && (inTree || canCreateProjects) && (
            <div className="flex flex-wrap items-center gap-2" data-tutorial="projects-create-btn">
              <CreateInCompany permission="projects.create">
                <ProjectFromTemplateSheet />
                <CreateProjectSheet />
              </CreateInCompany>
            </div>
          )}
        </div>
      </div>

      <WorkInGroupNotice />

      <ClosedCompanies path="/projects" />

      <div data-tutorial="projects-list"><ProjectList /></div>

      <div className="flex-1 overflow-hidden">
          <div className="flex justify-between items-center mb-4">
              <h2 className="text-2xl font-bold font-headline">{t('projects.allTasks')}</h2>
          </div>
          <div data-tutorial="projects-tasks-table"><TaskList /></div>
      </div>

      <ActivityFeed
        title={t('projects.projectActivity')}
        entityType="project"
        limit={8}
        emptyMessage={t('projects.noActivityYet')}
      />
    </div>
  );
}
