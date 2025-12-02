import { CommonModule } from '@angular/common';
import { ChangeDetectorRef, Component, OnInit, ViewChild } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatIconModule } from '@angular/material/icon';
import { MatPaginator, MatPaginatorModule, PageEvent } from '@angular/material/paginator';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatTableModule } from '@angular/material/table';
import { MatToolbarModule } from '@angular/material/toolbar';
import { MatSlideToggleModule } from '@angular/material/slide-toggle';
import { MatButtonToggleModule } from '@angular/material/button-toggle';
import { MatMenuModule } from '@angular/material/menu';
import { MatDialog } from '@angular/material/dialog';
import { FormsModule } from '@angular/forms';

import { SailPointSDKService } from '../sailpoint-sdk.service';
import { GenericDialogComponent } from '../generic-dialog/generic-dialog.component';
import { WorkflowExecutionV2025, WorkflowV2025 } from 'sailpoint-api-client';

interface WorkflowWithStats extends WorkflowV2025 {
    statsLoaded?: boolean;
    failureCount?: number;
}

@Component({
    selector: 'app-workflow-status',
    standalone: true,
    imports: [
        CommonModule,
        MatButtonModule,
        MatCardModule,
        MatIconModule,
        MatTableModule,
        MatToolbarModule,
        MatProgressSpinnerModule,
        MatPaginatorModule,
        MatSlideToggleModule,
        MatButtonToggleModule,
        MatMenuModule,
        FormsModule
    ],
    templateUrl: './workflow-status.component.html',
    styleUrls: ['./workflow-status.component.scss']
})
export class WorkflowStatusComponent implements OnInit {
    title = 'Workflow Status';

    // Workflows
    // Workflows
    workflows: WorkflowWithStats[] = [];
    filteredWorkflows: WorkflowWithStats[] = [];
    workflowColumns: string[] = ['name', 'owner', 'enabled', 'failures', 'action'];

    // Executions
    executions: WorkflowExecutionV2025[] = [];
    filteredExecutions: WorkflowExecutionV2025[] = [];
    executionColumns: string[] = ['startTime', 'status', 'action'];

    selectedWorkflow: WorkflowWithStats | null = null;

    loading = false;
    loadingExecutions = false;

    // Pagination (for workflows)
    pageSize = 10;
    pageIndex = 0;
    totalCount = 0;

    // Filter
    showFailedOnly = false;
    workflowStatusFilter: 'all' | 'enabled' | 'disabled' = 'all';
    failureStatsMode: 'last50' | 'today' = 'last50';

    @ViewChild(MatPaginator) paginator!: MatPaginator;

    constructor(
        private sdk: SailPointSDKService,
        private dialog: MatDialog,
        private cdr: ChangeDetectorRef
    ) { }

    ngOnInit() {
        void this.loadWorkflows();
    }

    async loadWorkflows() {
        this.loading = true;
        this.selectedWorkflow = null;
        this.executions = [];

        try {
            const response = await this.sdk.listWorkflows();
            this.workflows = response.data ?? [];
            this.applyWorkflowFilter();
            this.totalCount = this.filteredWorkflows.length;

            this.cdr.detectChanges();

            // Fetch stats asynchronously
            void this.fetchFailureStats();
        } catch (error) {
            this.openMessageDialog('Error loading workflows: ' + String(error), 'Error');
        } finally {
            this.loading = false;
        }
    }

    async fetchFailureStats() {
        const startOfDay = new Date();
        startOfDay.setHours(0, 0, 0, 0);

        for (const workflow of this.workflows) {
            if (!workflow.enabled) {
                workflow.statsLoaded = true;
                continue;
            }
            try {
                if (!workflow.id) {
                    continue;
                }
                // For 'today', we might need more than 50 if there are many runs today, 
                // but for now 50 is a reasonable fetch limit to check recent failures.
                // Ideally we would use a filter in the API if supported, e.g. filters: 'startTime ge ...'
                const request = {
                    id: workflow.id,
                    limit: 50,
                    offset: 0,
                    count: true
                };

                // If the API supports filters, we could add it here. 
                // For now, we'll fetch recent runs and filter client-side for 'today'.

                const response = await this.sdk.getWorkflowExecutions(request);
                const executions = response.data ?? [];

                let failureCount = 0;

                if (this.failureStatsMode === 'today') {
                    failureCount = executions.filter(e => {
                        const startTime = e.startTime ? new Date(e.startTime) : new Date();
                        return e.status === 'Failed' && startTime >= startOfDay;
                    }).length;
                } else {
                    // last50
                    failureCount = executions.filter(e => e.status === 'Failed').length;
                }

                workflow.failureCount = failureCount;
                workflow.statsLoaded = true;
            } catch (error) {
                console.error(`Failed to fetch stats for workflow ${workflow.id}`, error);
                workflow.failureCount = -1; // Indicate error
                workflow.statsLoaded = true;
            }
            this.cdr.detectChanges();
        }
    }

    setFailureStatsMode(mode: 'last50' | 'today') {
        if (this.failureStatsMode !== mode) {
            this.failureStatsMode = mode;
            // Reset stats and re-fetch
            this.workflows.forEach(w => {
                if (w.enabled) {
                    w.statsLoaded = false;
                    w.failureCount = undefined;
                }
            });
            void this.fetchFailureStats();
        }
    }

    applyWorkflowFilter() {
        if (this.workflowStatusFilter === 'all') {
            this.filteredWorkflows = [...this.workflows];
        } else {
            const isEnabled = this.workflowStatusFilter === 'enabled';
            this.filteredWorkflows = this.workflows.filter(w => w.enabled === isEnabled);
        }
        this.totalCount = this.filteredWorkflows.length;
        if (this.paginator) {
            this.paginator.firstPage();
        }
    }

    setWorkflowFilter(filter: 'all' | 'enabled' | 'disabled') {
        this.workflowStatusFilter = filter;
        this.applyWorkflowFilter();
    }

    onWorkflowFilterChange() {
        this.applyWorkflowFilter();
    }

    async onSelectWorkflow(workflow: WorkflowWithStats) {
        this.selectedWorkflow = workflow;
        this.loadingExecutions = true;
        this.executions = [];
        this.filteredExecutions = [];

        try {
            // Fetch executions for this workflow
            if (!workflow.id) {
                return;
            }
            const request = {
                id: workflow.id,
                limit: 50,
                offset: 0,
                count: true
            };

            const response = await this.sdk.getWorkflowExecutions(request);
            this.executions = response.data ?? [];
            this.applyExecutionFilter();

        } catch (error) {
            this.openMessageDialog('Error loading executions: ' + String(error), 'Error');
        } finally {
            this.loadingExecutions = false;
            this.cdr.detectChanges();
        }
    }

    applyExecutionFilter() {
        if (this.showFailedOnly) {
            this.filteredExecutions = this.executions.filter(e => e.status === 'Failed');
        } else {
            this.filteredExecutions = [...this.executions];
        }
    }

    onFilterChange() {
        this.applyExecutionFilter();
    }

    onPageChange(event: PageEvent) {
        this.pageSize = event.pageSize;
        this.pageIndex = event.pageIndex;
        // Client-side pagination for workflows if needed, or just slice
    }

    get visibleWorkflows(): WorkflowWithStats[] {
        const start = this.pageIndex * this.pageSize;
        return this.filteredWorkflows.slice(start, start + this.pageSize);
    }

    onViewDetails(execution: WorkflowExecutionV2025) {
        try {
            const details = JSON.stringify(execution, null, 2);
            this.openMessageDialog(details, `Execution Details: ${execution.id}`);
        } catch (error) {
            this.openMessageDialog(`Failed to load details: ${String(error)}`, 'Error');
        }
    }

    openMessageDialog(message: string, title: string) {
        this.dialog.open(GenericDialogComponent, {
            minWidth: '600px',
            data: {
                title: title,
                message: message
            }
        });
    }

    getStatusColor(status: string | undefined): string {
        switch (status) {
            case 'Completed': return 'primary';
            case 'Failed': return 'warn';
            case 'Cancelled': return 'accent';
            default: return '';
        }
    }

    backToWorkflows() {
        this.selectedWorkflow = null;
        this.executions = [];
    }
}

