import React from 'react';
import { Check, Lock, LogOut, Plus, UserCheck, Users } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useFamily } from '../../context/FamilyContext';
import { Avatar } from '../ui/Avatar';
import { Modal } from '../ui/Modal';

interface SwitchAccountModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const SwitchAccountModal: React.FC<SwitchAccountModalProps> = ({ isOpen, onClose }) => {
  const { user, logout } = useAuth();
  const { currentFamily, userFamilies, switchFamily, setCurrentRoute } = useFamily();

  return (
    <Modal isOpen={isOpen} onClose={onClose} title="Switch Account & Space" maxWidth="sm">
      <div className="space-y-4">
        {/* Current Active Account Card */}
        <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200/80 dark:border-slate-700 flex items-center gap-3">
          <Avatar
            src={user?.avatar || user?.profileImage}
            name={user?.name || user?.fullName || 'You'}
            size="md"
          />
          <div className="min-w-0 flex-1">
            <p className="text-sm font-extrabold text-slate-900 dark:text-white truncate">
              {user?.name || user?.fullName || 'FamilyHub User'}
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
              {user?.email || user?.phone || 'Signed in'}
            </p>
          </div>
          <span className="inline-flex items-center gap-1 px-2 py-1 rounded-full bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 text-[10px] font-bold shrink-0">
            <UserCheck className="w-3 h-3" /> Active
          </span>
        </div>

        {/* Family Spaces */}
        <div className="space-y-1.5">
          <p className="px-1 text-[11px] font-bold uppercase tracking-wider text-slate-400">
            Your Family Spaces ({userFamilies.length})
          </p>
          <div className="max-h-52 overflow-y-auto space-y-1.5 pr-0.5">
            {userFamilies.map((f) => {
              const isSelected = f.family.id === currentFamily?.id;
              return (
                <button
                  key={f.family.id}
                  type="button"
                  onClick={() => {
                    switchFamily(f.family.id);
                    setCurrentRoute('chat');
                    onClose();
                  }}
                  className={`w-full flex items-center justify-between p-2.5 rounded-xl border text-left transition-colors cursor-pointer ${
                    isSelected
                      ? 'bg-emerald-50/80 dark:bg-emerald-950/40 border-emerald-300/80 dark:border-emerald-800 text-emerald-900 dark:text-emerald-200'
                      : 'bg-white dark:bg-slate-900 border-slate-200/80 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/60 text-slate-800 dark:text-slate-200'
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    {f.family.photo || f.family.avatar ? (
                      <Avatar
                        src={f.family.photo || f.family.avatar}
                        name={f.family.name}
                        size="sm"
                      />
                    ) : (
                      <div className="w-8 h-8 rounded-full bg-emerald-100 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300 flex items-center justify-center shrink-0">
                        <Users className="w-4 h-4" />
                      </div>
                    )}
                    <div className="min-w-0">
                      <p className="text-xs font-bold truncate">{f.family.name}</p>
                      <p className="text-[10px] text-slate-400 capitalize truncate">
                        {f.membership?.role || 'Member'}
                      </p>
                    </div>
                  </div>
                  {isSelected && <Check className="w-4 h-4 text-emerald-600 shrink-0" />}
                </button>
              );
            })}
          </div>
        </div>

        {/* Actions */}
        <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-1.5">
          <button
            type="button"
            onClick={() => {
              onClose();
              setCurrentRoute('personal');
            }}
            className="w-full flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-xs font-bold text-indigo-700 dark:text-indigo-300 bg-indigo-50/70 dark:bg-indigo-950/40 hover:bg-indigo-100/80 transition-colors cursor-pointer"
          >
            <Lock className="w-4 h-4" />
            <span>Switch to My Private Space</span>
          </button>

          <button
            type="button"
            onClick={() => {
              onClose();
              window.dispatchEvent(new CustomEvent('familyhub:open-onboarding'));
            }}
            className="w-full flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-xs font-bold text-emerald-700 dark:text-emerald-300 bg-emerald-50/70 dark:bg-emerald-950/40 hover:bg-emerald-100/80 transition-colors cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>Join or Create Another Family</span>
          </button>

          <button
            type="button"
            onClick={() => {
              onClose();
              void logout();
            }}
            className="w-full flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-xs font-bold text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors cursor-pointer"
          >
            <LogOut className="w-4 h-4" />
            <span>Switch User Account (Sign out)</span>
          </button>
        </div>
      </div>
    </Modal>
  );
};
