import { useState, type FormEvent } from 'react';
import { KeyRound, Lock } from 'lucide-react';
import { manageSessionPin } from '../lib/apiClient';

interface PinLockScreenProps {
  onUnlocked: () => Promise<void>;
}

export function PinLockScreen({ onUnlocked }: PinLockScreenProps) {
  const [pin, setPin] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const handleUnlock = async (e: FormEvent) => {
    e.preventDefault();
    if (!pin.trim()) return;
    setLoading(true);
    setError('');
    try {
      await manageSessionPin('unlock', pin);
      await onUnlocked();
    } catch (err) {
      setError(err instanceof Error ? err.message : '잠금 해제에 실패했습니다.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
      <form
        onSubmit={handleUnlock}
        className="max-w-sm w-full bg-white border border-slate-200 rounded-2xl p-6 space-y-5"
      >
        <div className="space-y-1.5">
          <div className="flex items-center gap-2 text-blue-900">
            <Lock className="w-5 h-5" />
            <span className="text-xs font-semibold">세종시 다정동 행정복지센터</span>
          </div>
          <h1 className="text-xl font-bold text-slate-900">행정 보안 PIN 잠금 해제</h1>
          <p className="text-xs text-slate-500 leading-relaxed">
            직능단체 위원 개인정보 보호를 위해 화면이 잠겨 있습니다. 설정한 보안 PIN을 입력해 주세요.
          </p>
        </div>

        {error && (
          <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700">
            {error}
          </div>
        )}

        <div>
          <label className="block text-xs font-medium text-slate-700 mb-1.5" htmlFor="unlock-pin">
            보안 PIN (숫자 4~8자리)
          </label>
          <div className="relative">
            <KeyRound className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              id="unlock-pin"
              type="password"
              inputMode="numeric"
              autoFocus
              required
              value={pin}
              onChange={(e) => setPin(e.target.value)}
              placeholder="••••"
              className="w-full min-h-[48px] pl-9 pr-3 py-2 border border-slate-300 rounded-xl font-mono-num text-base tracking-widest focus:outline-none focus:ring-2 focus:ring-blue-900/20 focus:border-blue-900"
            />
          </div>
        </div>

        <button
          type="submit"
          disabled={loading}
          className="w-full min-h-[48px] px-4 py-2.5 rounded-xl bg-blue-900 hover:bg-blue-800 disabled:opacity-60 text-white text-sm font-semibold cursor-pointer"
        >
          {loading ? '검증 중...' : '잠금 해제'}
        </button>
      </form>
    </div>
  );
}
