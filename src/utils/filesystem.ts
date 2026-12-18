import * as fs from 'fs/promises';
import * as path from 'path';

export async function exists(filePath: string): Promise<boolean> {
    try {
        await fs.lstat(filePath);
        return true;
    } catch (error) {
        if (typeof error === 'object' && error !== null && 'code' in error && error.code === 'ENOENT') {
            return false;
        }
        throw error;
    }
}

export async function getDirectorySize(filePath: string): Promise<number> {
    try {
        const stats = await fs.lstat(filePath);

        if (stats.isSymbolicLink()) {
            return 0;
        }

        if (!stats.isDirectory()) {
            return stats.size;
        }

        let size = 0;
        for (const child of await fs.readdir(filePath)) {
            size += await getDirectorySize(path.join(filePath, child));
        }
        return size;
    } catch {
        return 0;
    }
}

export function isWithinDirectory(directory: string, filePath: string): boolean {
    const relativePath = path.relative(directory, filePath);
    return (
        relativePath !== '' &&
        relativePath !== '..' &&
        !relativePath.startsWith(`..${path.sep}`) &&
        !path.isAbsolute(relativePath)
    );
}

export function getNumberOfDays(date: Date, currentDate: Date = new Date()): number {
    const oneDay = 1000 * 60 * 60 * 24;
    return Math.round((currentDate.getTime() - date.getTime()) / oneDay);
}
