import AdminDashboard from './AdminDashboard';
import AccountsPanel from './AccountsPanel';
import AuditPanel from './AuditPanel';
import type { TabId } from './Dashboard';
import type { User } from '../data';

interface Props {
  activeTab: TabId;
  language: 'ar' | 'en';
  currentUser: User;
}

export default function SystemAdminDashboard(props: Props) {
  return (
    <>
      <AdminDashboard {...props} />
      {props.activeTab === 'overview' && <AccountsPanel language={props.language} currentUserId={props.currentUser.id} />}
      {props.activeTab === 'overview' && <AuditPanel language={props.language} />}
    </>
  );
}
