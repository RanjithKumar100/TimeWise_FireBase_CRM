'use client';

import React, { useState, useMemo } from 'react';
import { apiFetch } from '@/lib/api/fetch';
import type { Employee } from '@/lib/types';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from '@/components/ui/alert-dialog';
import { Pagination, PaginationInfo } from '@/components/ui/pagination';
import { useToast } from '@/hooks/use-toast';
import { ExternalLink, UserX, UserCheck, Trash2, Shield, User, Eye, Code } from 'lucide-react';

interface ManageUsersProps {
  employees: Employee[];
  onUserAdded?: (newUser: Employee) => void;
  onUserUpdated: (updatedUser: Employee) => void;
  onUserDeleted: (userId: string) => void;
}

const ITEMS_PER_PAGE = 10;

export default function ManageUsers({ employees, onUserUpdated, onUserDeleted }: ManageUsersProps) {
  const { toast } = useToast();
  const [loading, setLoading] = useState<string | null>(null);
  const [currentPage, setCurrentPage] = useState(1);

  // Pagination logic
  const totalPages = Math.ceil(employees.length / ITEMS_PER_PAGE);
  const paginatedEmployees = useMemo(() => {
    const startIndex = (currentPage - 1) * ITEMS_PER_PAGE;
    return employees.slice(startIndex, startIndex + ITEMS_PER_PAGE);
  }, [employees, currentPage]);

  const handlePageChange = (page: number) => {
    setCurrentPage(page);
  };

  const handleToggleUserStatus = async (user: Employee) => {
    try {
      setLoading(user.id);
      const response = await apiFetch(`/api/users/${user.id}`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${localStorage.getItem('timewise-auth-token')}`
        },
        body: JSON.stringify({ isActive: !user.isActive })
      });

      if (!response.ok) {
        const error = await response.json();
        throw new Error(error.message || 'Failed to update user status');
      }

      const result = await response.json();
      const updatedUser: Employee = {
        ...user,
        isActive: result.data.user.isActive,
      };
      
      onUserUpdated(updatedUser);
      toast({
        title: 'User Updated!',
        description: `${user.name} has been ${updatedUser.isActive ? 'activated' : 'deactivated'}.`,
      });
    } catch (error: any) {
      toast({
        title: 'Error',
        description: error.message || 'Failed to update user status',
        variant: 'destructive',
      });
    } finally {
      setLoading(null);
    }
  };

  const handleDeleteUser = async (user: Employee) => {
    try {
      setLoading(user.id);
      const response = await apiFetch(`/api/users/${user.id}`, {
        method: 'DELETE',
        headers: {
          'Authorization': `Bearer ${localStorage.getItem('timewise-auth-token')}`
        }
      });

      if (!response.ok) {
        const error = await response.json();
        throw new Error(error.message || 'Failed to delete user');
      }

      onUserDeleted(user.id);
      toast({
        title: 'User Deleted!',
        description: `${user.name} has been permanently removed. Their work logs have been preserved.`,
      });
    } catch (error: any) {
      toast({
        title: 'Error',
        description: error.message || 'Failed to delete user',
        variant: 'destructive',
      });
    } finally {
      setLoading(null);
    }
  };

  const portalUrl = process.env.NEXT_PUBLIC_LOF_PORTAL_URL ?? 'http://localhost:3002';

  return (
    <div className="flex flex-col gap-6">
      {/* Portal redirect banner */}
      <div className="flex items-center justify-between rounded-lg border border-amber-200 bg-amber-50 px-4 py-3">
        <div className="flex items-start gap-3">
          <div className="mt-0.5 shrink-0 text-amber-500">
            <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
            </svg>
          </div>
          <div>
            <p className="text-sm font-semibold text-amber-800">User creation is managed through the Platform Portal</p>
            <p className="text-sm text-amber-700 mt-0.5">
              Creating users here is disabled. Add employees in the Portal — they are automatically provisioned across TimeWise, SyncFlow, and all LOF apps via SSO.
            </p>
          </div>
        </div>
        <a
          href={`${portalUrl}/employee-management`}
          target="_blank"
          rel="noreferrer"
        >
          <Button size="sm" variant="outline" className="shrink-0 ml-4 border-amber-300 text-amber-800 hover:bg-amber-100">
            <ExternalLink className="h-3.5 w-3.5 mr-1.5" />
            Open Portal
          </Button>
        </a>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Team Members ({employees.length})</CardTitle>
          <CardDescription>Manage all users in the system.</CardDescription>
        </CardHeader>
        <CardContent>
          <div className="rounded-md border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>User</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Role</TableHead>
                  <TableHead className="text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {paginatedEmployees.map((user) => (
                  <TableRow key={user.id}>
                    <TableCell>
                      <div>
                        <div className="font-medium">{user.name}</div>
                        <div className="text-sm text-muted-foreground">{user.email}</div>
                      </div>
                    </TableCell>
                    <TableCell>
                      <Badge 
                        variant={user.isActive ? 'default' : 'secondary'}
                        className={user.isActive ? 'bg-green-100 text-green-800' : 'bg-gray-100 text-gray-800'}
                      >
                        {user.isActive ? 'Active' : 'Inactive'}
                      </Badge>
                    </TableCell>
                    <TableCell>
                      <div className="flex items-center gap-1">
                        {user.role === 'Admin' ? (
                          <Shield className="h-4 w-4 text-blue-600" />
                        ) : user.role === 'Inspection' ? (
                          <Eye className="h-4 w-4 text-purple-600" />
                        ) : user.role === 'Developer' ? (
                          <Code className="h-4 w-4 text-green-600" />
                        ) : (
                          <User className="h-4 w-4 text-gray-600" />
                        )}
                        <span>{user.role}</span>
                      </div>
                    </TableCell>
                    <TableCell className="text-right">
                      <div className="flex items-center justify-end gap-2">
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => handleToggleUserStatus(user)}
                          disabled={loading === user.id}
                          className={user.isActive ? 'text-orange-600 hover:text-orange-700' : 'text-green-600 hover:text-green-700'}
                        >
                          {user.isActive ? (
                            <>
                              <UserX className="h-4 w-4 mr-1" />
                              Deactivate
                            </>
                          ) : (
                            <>
                              <UserCheck className="h-4 w-4 mr-1" />
                              Activate
                            </>
                          )}
                        </Button>
                        <AlertDialog>
                          <AlertDialogTrigger asChild>
                            <Button
                              variant="outline"
                              size="sm"
                              disabled={loading === user.id}
                              className="text-red-600 hover:text-red-700"
                            >
                              <Trash2 className="h-4 w-4 mr-1" />
                              Delete
                            </Button>
                          </AlertDialogTrigger>
                          <AlertDialogContent>
                            <AlertDialogHeader>
                              <AlertDialogTitle>Delete User</AlertDialogTitle>
                              <AlertDialogDescription>
                                Are you sure you want to permanently delete <strong>{user.name}</strong>? 
                                This action cannot be undone, but their work log data will be preserved in the system.
                              </AlertDialogDescription>
                            </AlertDialogHeader>
                            <AlertDialogFooter>
                              <AlertDialogCancel>Cancel</AlertDialogCancel>
                              <AlertDialogAction
                                onClick={() => handleDeleteUser(user)}
                                className="bg-red-600 hover:bg-red-700"
                              >
                                Delete User
                              </AlertDialogAction>
                            </AlertDialogFooter>
                          </AlertDialogContent>
                        </AlertDialog>
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
                {paginatedEmployees.length === 0 && employees.length === 0 && (
                  <TableRow>
                    <TableCell colSpan={4} className="text-center py-8 text-muted-foreground">
                      No users found. Create your first user to get started.
                    </TableCell>
                  </TableRow>
                )}
                {paginatedEmployees.length === 0 && employees.length > 0 && (
                  <TableRow>
                    <TableCell colSpan={4} className="text-center py-8 text-muted-foreground">
                      No users found on this page.
                    </TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          </div>
          {employees.length > ITEMS_PER_PAGE && (
            <div className="flex flex-col sm:flex-row items-center justify-between gap-4 mt-4">
              <PaginationInfo 
                currentPage={currentPage}
                totalPages={totalPages}
                totalItems={employees.length}
                itemsPerPage={ITEMS_PER_PAGE}
              />
              <Pagination 
                currentPage={currentPage}
                totalPages={totalPages}
                onPageChange={handlePageChange}
              />
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
