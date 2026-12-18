export interface CleanupItem {
    path: string;
    reason: string;
    size: number;
}

export interface CleanupPlan {
    root: string;
    items: CleanupItem[];
}
