'use client';

import * as React from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
  SheetFooter,
  SheetClose,
} from '@/components/ui/sheet';
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '@/components/ui/form';
import { Textarea } from '@/components/ui/textarea';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { getAssignable, type CompanyMember } from '@/services/userService';
import { displayName, allNames } from '@/lib/display-name';
import { createTask, getTasks } from '@/services/projectService';
import type { Project } from '@/lib/types';
import { taskPriorities, taskRecurrences } from '@/modules/projects/types';
import { priorityName, recurrenceName } from '@/modules/projects/lib/task-meta';
import { TaskDatesPicker } from './task-dates-picker';
import { StageSelect, useProjectStages } from './stage-select';
import { PlusCircle, Sparkles, User, X } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Badge } from '@/components/ui/badge';
import { useToast } from '@/hooks/use-toast';
// AI tag suggestion removed; fallback heuristic in component
import { useCompany } from '@/context/company-context';
import { useI18n } from '@/context/i18n-context';
import { MultiSelect, type MultiSelectItem } from '@/components/ui/multi-select';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Lock } from 'lucide-react';
import { useRouter } from 'next/navigation';
import type { Task } from '@/modules/projects/types';
import { canViewProject, useSeesAllProjects } from '@/modules/projects/lib/access';

const priorityValues = ['Low', 'Medium', 'High', 'Urgent'] as const;

// Sentinel for the "No project" option — Radix Select items can't use an empty value.
const NO_PROJECT = 'none';

const createTaskSchema = z.object({
  projectId: z.string().optional(),
  title: z.string().min(3, 'Title must be at least 3 characters.'),
  description: z.string().optional(),
  assignedUserIds: z.array(z.string()).optional(),
  priority: z.enum(priorityValues),
  dueDate: z.date().optional(),
  startDate: z.date().optional(),
  milestoneId: z.string().nullable().optional(),
  tags: z.array(z.string()).optional(),
  color: z.string().optional(),
  parentTaskId: z.string().optional(),
  isPrivate: z.boolean().optional(),
  recurrence: z.enum(['none', 'daily', 'weekly', 'monthly']).optional(),
});

type CreateTaskFormValues = z.infer<typeof createTaskSchema>;

export function CreateTaskSheet({ lockedProjectId }: { lockedProjectId?: string } = {}) {
  const router = useRouter();
  const [open, setOpen] = React.useState(false);
  const [tagInput, setTagInput] = React.useState('');
  const [suggestedTags, setSuggestedTags] = React.useState<string[]>([]);
  const [isSuggesting, setIsSuggesting] = React.useState(false);
  const { toast } = useToast();
  const { language } = useI18n();
  const tr = (en: string, ar: string) => (language === 'ar' ? ar : en);
  const { selectedCompany, currentUser, projects } = useCompany();
  const seesAllProjects = useSeesAllProjects();

  const [visibleProjects, setVisibleProjects] = React.useState<Project[]>([]);
  const [members, setMembers] = React.useState<CompanyMember[]>([]);
  const companyUsers: MultiSelectItem[] = members.map((u) => ({
    value: u.id,
    label: u.companyName ? `${displayName(u, language)} — ${u.companyName}` : displayName(u, language),
    keywords: allNames(u),
    icon: User,
  }));
  const [companyTasks, setCompanyTasks] = React.useState<Task[]>([]);

  const form = useForm<CreateTaskFormValues>({
    resolver: zodResolver(createTaskSchema),
    defaultValues: {
        projectId: lockedProjectId ?? '',
        title: '',
        description: '',
        assignedUserIds: [],
        priority: 'Medium',
        tags: [],
        color: '#cccccc',
        parentTaskId: 'none',
        isPrivate: false,
        recurrence: 'none',
    },
  });

  React.useEffect(() => {
    async function loadData() {
        if (!selectedCompany || !currentUser) return;
        
        const [users, tasks] = await Promise.all([
          getAssignable(selectedCompany.id),
          getTasks(),
        ]);
        
        const filteredProjects = projects.filter(p => 
            p.companyId === selectedCompany?.id &&
            canViewProject(p, currentUser.id, seesAllProjects)
        );
        setVisibleProjects(filteredProjects);
        setCompanyTasks(tasks.filter(t => t.companyId === selectedCompany.id));
        
        setMembers(users);
    }
    if (open) {
      loadData();
    }
  }, [selectedCompany, open, currentUser, projects, seesAllProjects]);

  // When opened from inside a project, the task belongs to that project.
  React.useEffect(() => {
    if (open && lockedProjectId) form.setValue('projectId', lockedProjectId);
  }, [open, lockedProjectId, form]);
  const watchedProject = form.watch('projectId');
  const stages = useProjectStages(open && watchedProject && watchedProject !== NO_PROJECT ? watchedProject : null);
  // A stage belongs to one project: choosing another project lets go of it.
  React.useEffect(() => { form.setValue('milestoneId', null); }, [watchedProject, form]);

  const descriptionValue = form.watch('description') || '';
  const tagsValue = form.watch('tags') || [];

  const handleSuggestTags = () => {
    if (!descriptionValue) {
      toast({
        variant: 'destructive',
        title: tr('Description needed', 'الوصف مطلوب'),
        description: tr('Please enter a description to suggest tags.', 'الرجاء إدخال وصف لاقتراح الوسوم.'),
      });
      return;
    }
    setIsSuggesting(true);
    // Simple heuristic: split words, filter short/common tokens
    const words = descriptionValue
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((w) => w.length > 3 && !['task', 'project', 'user', 'with', 'that', 'this', 'have'].includes(w));
    const uniq = Array.from(new Set(words)).slice(0, 5);
    setSuggestedTags(uniq.filter((t) => !tagsValue.includes(t)));
    setIsSuggesting(false);
  };

  const addTag = (tag: string) => {
    const newTag = tag.trim();
    const currentTags = form.getValues('tags') || [];
    if (newTag && !currentTags.includes(newTag)) {
      form.setValue('tags', [...currentTags, newTag]);
      setSuggestedTags(suggestedTags.filter(t => t !== newTag));
    }
    setTagInput('');
  };

  const removeTag = (tagToRemove: string) => {
    const currentTags = form.getValues('tags') || [];
    form.setValue('tags', currentTags.filter((tag) => tag !== tagToRemove));
  };
  
  const onSubmit = async (data: CreateTaskFormValues) => {
    if (!selectedCompany) return;
    try {
        await createTask({
            ...data,
            companyId: selectedCompany.id,
            description: data.description || '',
            projectId: data.projectId && data.projectId !== NO_PROJECT ? data.projectId : '',
            tags: data.tags || [],
            parentTaskId: data.parentTaskId && data.parentTaskId !== 'none' ? data.parentTaskId : undefined,
            recurrence: data.recurrence && data.recurrence !== 'none' ? data.recurrence : undefined,
            milestoneId: data.milestoneId || undefined,
        });
        toast({
        title: tr('Task Created', 'تم إنشاء المهمة'),
        description: tr(`Task "${data.title}" has been created.`, `تم إنشاء المهمة "${data.title}".`),
        });
        form.reset();
        setOpen(false);
        router.refresh();
    } catch {
         toast({
            variant: 'destructive',
            title: tr('Error', 'خطأ'),
            description: tr('Failed to create task.', 'فشل إنشاء المهمة.'),
        });
    }
  }


  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger asChild>
        <Button><PlusCircle className="me-2 h-4 w-4" />{tr('New Task', 'مهمة جديدة')}</Button>
      </SheetTrigger>
      <SheetContent className="w-full max-w-2xl sm:max-w-2xl flex flex-col">
       <Form {...form}>
        <form onSubmit={form.handleSubmit(onSubmit)} className="flex flex-col h-full">
            <SheetHeader>
              <SheetTitle>{tr('Create New Task', 'إنشاء مهمة جديدة')}</SheetTitle>
              <SheetDescription>
                {tr('Fill in the details below to add a new task to a project.', 'املأ التفاصيل أدناه لإضافة مهمة جديدة إلى مشروع.')}
              </SheetDescription>
            </SheetHeader>
            <div className="flex-1 overflow-y-auto pe-6 -me-6">
              <div className="grid gap-4 py-4">
                {lockedProjectId ? (
                  <div className="grid grid-cols-4 items-center gap-4">
                    <FormLabel className="text-end">{tr('Project', 'المشروع')}</FormLabel>
                    <div className="col-span-3 flex items-center gap-2 rounded-md border bg-muted/30 px-3 py-2 text-sm">
                      {(() => {
                        const p = projects.find((pr) => pr.id === lockedProjectId);
                        return (
                          <>
                            {p && <span className="h-3 w-3 rounded-full" style={{ backgroundColor: p.color }} />}
                            {p ? displayName(p, language) : '—'}
                          </>
                        );
                      })()}
                    </div>
                  </div>
                ) : (
                  <FormField
                    control={form.control}
                    name="projectId"
                    render={({ field }) => (
                      <FormItem className="grid grid-cols-4 items-center gap-4">
                        <FormLabel className="text-end">{tr('Project', 'المشروع')}</FormLabel>
                        <div className="col-span-3">
                          <Select
                            onValueChange={(v) => field.onChange(v === NO_PROJECT ? '' : v)}
                            value={field.value || NO_PROJECT}
                          >
                            <FormControl>
                              <SelectTrigger>
                                <SelectValue placeholder={tr('No project (optional)', 'بدون مشروع (اختياري)')} />
                              </SelectTrigger>
                            </FormControl>
                            <SelectContent>
                              <SelectItem value={NO_PROJECT}>
                                <span className="text-muted-foreground">{tr('No project', 'بدون مشروع')}</span>
                              </SelectItem>
                              {visibleProjects.map((project) => (
                                <SelectItem key={project.id} value={project.id}>
                                  <div className="flex items-center gap-2">
                                    <span className="h-3 w-3 rounded-full" style={{ backgroundColor: project.color }} />
                                    {displayName(project, language)}
                                  </div>
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                          <FormMessage />
                        </div>
                      </FormItem>
                    )}
                  />
                )}
                 <FormField
                  control={form.control}
                  name="title"
                  render={({ field }) => (
                    <FormItem className="grid grid-cols-4 items-center gap-4">
                      <FormLabel className="text-end">{tr('Title', 'العنوان')}</FormLabel>
                      <div className="col-span-3">
                         <FormControl>
                            <Input placeholder={tr('e.g. Design homepage mockups', 'مثال: تصميم نماذج الصفحة الرئيسية')} {...field} />
                        </FormControl>
                        <FormMessage />
                      </div>
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="description"
                  render={({ field }) => (
                     <FormItem className="grid grid-cols-4 items-start gap-4">
                      <FormLabel className="text-end pt-2">{tr('Description', 'الوصف')}</FormLabel>
                      <div className="col-span-3">
                        <FormControl>
                          <Textarea
                            placeholder={tr('Add a detailed description for the task...', 'أضف وصفاً مفصلاً للمهمة...')}
                            className="min-h-[120px]"
                            {...field}
                          />
                        </FormControl>
                      </div>
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="parentTaskId"
                  render={({ field }) => {
                    const parentOptions = companyTasks.filter(
                      (t) => t.projectId === form.watch('projectId'),
                    );
                    return (
                      <FormItem className="grid grid-cols-4 items-center gap-4">
                        <FormLabel className="text-end">{tr('Parent Task', 'المهمة الأم')}</FormLabel>
                        <div className="col-span-3">
                          <Select onValueChange={field.onChange} value={field.value || 'none'}>
                            <FormControl>
                              <SelectTrigger>
                                <SelectValue placeholder={tr('No parent task', 'بدون مهمة أم')} />
                              </SelectTrigger>
                            </FormControl>
                            <SelectContent>
                              <SelectItem value="none">{tr('No parent task', 'بدون مهمة أم')}</SelectItem>
                              {parentOptions.map((task) => (
                                <SelectItem key={task.id} value={task.id}>
                                  {task.title}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                          <FormMessage />
                        </div>
                      </FormItem>
                    );
                  }}
                />
                <div className="grid grid-cols-4 items-start gap-4">
                  <Label className="text-end pt-2">{tr('Tags', 'الوسوم')}</Label>
                  <div className="col-span-3">
                    <div className="flex items-center gap-2 mb-2">
                        <Input
                            value={tagInput}
                            onChange={(e) => setTagInput(e.target.value)}
                            onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                    e.preventDefault();
                                    addTag(tagInput);
                                }
                            }}
                            placeholder={tr('Add a tag and press Enter', 'أضف وسماً واضغط Enter')}
                        />
                         <Button type="button" variant="outline" size="sm" onClick={handleSuggestTags} disabled={isSuggesting}>
                            <Sparkles className={cn("me-2 h-4 w-4", isSuggesting && "animate-spin")} />
                            {isSuggesting ? tr('Thinking...', 'جارٍ التفكير...') : tr('Suggest', 'اقتراح')}
                        </Button>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {tagsValue.map((tag) => (
                        <Badge key={tag} variant="default">
                          {tag}
                          <button type="button" onClick={() => removeTag(tag)} className="ms-2">
                            <X className="h-3 w-3" />
                          </button>
                        </Badge>
                      ))}
                    </div>
                     {suggestedTags.length > 0 && (
                        <div className="mt-2">
                            <p className="text-xs text-muted-foreground mb-1">{tr('Suggestions:', 'اقتراحات:')}</p>
                            <div className="flex flex-wrap gap-1">
                            {suggestedTags.map(tag => (
                                <Button key={tag} type="button" size="sm" variant="outline" onClick={() => addTag(tag)}>
                                    <PlusCircle className="h-3 w-3 me-1" />
                                    {tag}
                                </Button>
                            ))}
                            </div>
                        </div>
                    )}
                  </div>
                </div>
                 <FormField
                  control={form.control}
                  name="assignedUserIds"
                  render={({ field }) => (
                     <FormItem className="grid grid-cols-4 items-start gap-4">
                        <FormLabel className="text-end pt-2">{tr('Assignees', 'المسؤولون')}</FormLabel>
                        <div className="col-span-3">
                          <MultiSelect
                              items={companyUsers}
                              selected={field.value || []}
                              onChange={field.onChange}
                              placeholder={tr('Select assignees...', 'اختر المسؤولين...')}
                          />
                        </div>
                    </FormItem>
                  )}
                />
                 <FormField
                  control={form.control}
                  name="priority"
                  render={({ field }) => (
                     <FormItem className="grid grid-cols-4 items-center gap-4">
                      <FormLabel className="text-end">{tr('Priority', 'الأولوية')}</FormLabel>
                       <div className="col-span-3">
                          <Select onValueChange={field.onChange} value={field.value}>
                            <FormControl>
                              <SelectTrigger>
                                <SelectValue placeholder={tr('Select priority', 'اختر الأولوية')} />
                              </SelectTrigger>
                            </FormControl>
                            <SelectContent>
                              {taskPriorities.map((priority) => (
                                <SelectItem key={priority} value={priority}>
                                  {priorityName(priority, language)}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                          <FormMessage />
                        </div>
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="recurrence"
                  render={({ field }) => (
                    <FormItem className="grid grid-cols-4 items-center gap-4">
                      <FormLabel className="text-end">{tr('Repeat', 'التكرار')}</FormLabel>
                      <div className="col-span-3">
                        <Select onValueChange={field.onChange} value={field.value ?? 'none'}>
                          <FormControl>
                            <SelectTrigger><SelectValue /></SelectTrigger>
                          </FormControl>
                          <SelectContent>
                            <SelectItem value="none">{tr('Does not repeat', 'لا تتكرر')}</SelectItem>
                            {taskRecurrences.map((r) => (
                              <SelectItem key={r} value={r}>{recurrenceName(r, language)}</SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                        <p className="mt-1 text-xs text-muted-foreground">{tr('When it is done, the next one is made for you.', 'عند إنجازها تُنشأ المهمة التالية تلقائياً.')}</p>
                      </div>
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="isPrivate"
                  render={({ field }) => (
                    <FormItem className="grid grid-cols-4 items-center gap-4">
                      <FormLabel className="text-end flex items-center justify-end gap-1">
                        <Lock className="h-3.5 w-3.5" />
                        {tr('Private', 'خاصة')}
                      </FormLabel>
                      <div className="col-span-3 flex items-center gap-2">
                        <FormControl>
                          <Switch checked={!!field.value} onCheckedChange={field.onChange} />
                        </FormControl>
                        <span className="text-xs text-muted-foreground">
                          {tr(
                            'Only you and assignees can see this task',
                            'أنت والمكلفون فقط يمكنكم رؤية هذه المهمة',
                          )}
                        </span>
                      </div>
                    </FormItem>
                  )}
                />
                {stages.length > 0 && (
                  <FormItem className="grid grid-cols-4 items-center gap-4">
                    <FormLabel className="text-end">{tr('Stage', 'المرحلة')}</FormLabel>
                    <div className="col-span-3">
                      <StageSelect stages={stages} value={form.watch('milestoneId')} onChange={(id) => form.setValue('milestoneId', id)} />
                    </div>
                  </FormItem>
                )}
                <FormField
                  control={form.control}
                  name="dueDate"
                  render={({ field }) => (
                     <FormItem className="grid grid-cols-4 items-center gap-4">
                        <FormLabel className="text-end">{tr('Dates', 'التاريخ')}</FormLabel>
                        <div className="col-span-3">
                          <TaskDatesPicker
                            className="w-full"
                            value={{ startDate: form.watch('startDate'), dueDate: field.value }}
                            onChange={(next) => {
                              form.setValue('startDate', next.startDate ?? undefined);
                              field.onChange(next.dueDate);
                            }}
                          />
                          <FormMessage />
                        </div>
                    </FormItem>
                  )}
                />
                <FormField
                    control={form.control}
                    name="color"
                    render={({ field }) => (
                        <FormItem className="grid grid-cols-4 items-center gap-4">
                            <FormLabel className="text-end">{tr('Task Color', 'لون المهمة')}</FormLabel>
                            <FormControl>
                                <Input id="color" type="color" className="col-span-3 p-1" {...field} />
                            </FormControl>
                        </FormItem>
                    )}
                />
              </div>
            </div>
            <SheetFooter>
              <SheetClose asChild>
                <Button type="button" variant="outline">{tr('Cancel', 'إلغاء')}</Button>
              </SheetClose>
              <Button type="submit">{tr('Create Task', 'إنشاء المهمة')}</Button>
            </SheetFooter>
         </form>
        </Form>
      </SheetContent>
    </Sheet>
  );
}
