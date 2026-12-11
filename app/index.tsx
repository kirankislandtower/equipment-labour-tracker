import { View, Text, TextInput, TouchableOpacity, KeyboardAvoidingView, Platform, ActivityIndicator, Image, Linking } from 'react-native';
import { useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Building2, Eye, EyeOff } from 'lucide-react-native';
import { supabase } from '../lib/supabase';
import MessageModal, { MessageModalContent } from '../components/MessageModal';
import { useAuth } from '../lib/auth';

export default function LoginScreen() {
  const router = useRouter();
  const { t } = useTranslation();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [selectedRole, setSelectedRole] = useState<'FOREMAN' | 'DRIVER' | 'ADMIN'>('FOREMAN');
  const [roleLoading, setRoleLoading] = useState(false);
  const [messageModal, setMessageModal] = useState<MessageModalContent | null>(null);
  const { deactivatedNotice, showDeactivatedNotice, dismissDeactivatedNotice } = useAuth();

  // Shown both when a deleted account tries to sign in here and when an open
  // session is ended because admin deleted the login (see lib/auth.tsx).
  useEffect(() => {
    if (deactivatedNotice) {
      setMessageModal({ title: t('login.deactivatedTitle'), message: t('login.deactivatedMessage'), onClose: dismissDeactivatedNotice });
    }
  }, [deactivatedNotice]);

  const handleRoleToggle = (role: 'FOREMAN' | 'DRIVER' | 'ADMIN') => {
    if (role === selectedRole) return;
    setRoleLoading(true);
    setTimeout(() => {
      setSelectedRole(role);
      setRoleLoading(false);
    }, 400);
  };

  const handleLogin = async () => {
    if (loading) return;
    if (!username || !password) {
      setMessageModal({ title: t('login.missingDetailsTitle'), message: t('login.missingDetailsMessage') });
      return;
    }

    setLoading(true);
    try {
      // Append a pseudo-domain to allow Supabase to use its secure email/password auth 
      // while letting the user just type their username.
      const pseudoEmail = `${username.toLowerCase().trim()}@islandtower.local`;
      
      const { data, error } = await supabase.auth.signInWithPassword({
        email: pseudoEmail,
        password,
      });

      if (error) throw error;

      // Check role
      const { data: userData, error: userError } = await supabase
        .from('users')
        .select('role, deleted_at')
        .eq('id', data.user.id)
        .maybeSingle();

      if (userError) {
        console.error('Role check error:', userError);
      }

      if (userData?.deleted_at) {
        await supabase.auth.signOut();
        showDeactivatedNotice();
        setLoading(false);
        return;
      }

      let finalRole = selectedRole; // default to what they selected

      if (!userData) {
        if (selectedRole === 'FOREMAN') {
          // Auto-create profile for foremen -- a genuinely new account whose
          // signup trigger hasn't landed yet. Uses insert(), not upsert(): if
          // a row for this id actually exists already (the SELECT above just
          // failed to see it -- e.g. a brief RLS/replication race right after
          // sign-in) an upsert would silently overwrite that real role with
          // FOREMAN, letting anyone bypass the portal check below by racing
          // it. insert() fails with 23505 instead, so that case falls through
          // to re-fetch and validate for real.
          const { error: insertError } = await supabase.from('users').insert({
            id: data.user.id,
            full_name: username,
            email: pseudoEmail,
            role: 'FOREMAN'
          });

          if (insertError && insertError.code !== '23505') {
            console.error('Auto-create profile failed:', insertError);
          }

          if (insertError?.code === '23505') {
            const { data: realUserData } = await supabase
              .from('users')
              .select('role')
              .eq('id', data.user.id)
              .maybeSingle();

            if (realUserData && realUserData.role !== selectedRole) {
              await supabase.auth.signOut();
              setMessageModal({ title: t('login.incorrectPortalTitle'), message: t('login.incorrectPortalMessage', { role: realUserData.role }) });
              setLoading(false);
              return;
            }
            if (realUserData) finalRole = realUserData.role;
          }
        }
      } else {
        // Validate that they selected the correct portal
        if (userData.role !== selectedRole) {
          await supabase.auth.signOut();
          setMessageModal({ title: t('login.incorrectPortalTitle'), message: t('login.incorrectPortalMessage', { role: userData.role }) });
          setLoading(false);
          return;
        }
        finalRole = userData.role;
      }

      // Log the attendance ONLY for foremen
      if (finalRole !== 'ADMIN') {
        await supabase.from('attendance_logs').insert({
          user_id: data.user.id,
          action: 'LOGIN'
        });
      }

      if (finalRole === 'ADMIN') {
        router.replace('/(admin)/dashboard');
      } else {
        router.replace('/(app)/home');
      }
      
    } catch (error: any) {
      console.error(error);
      setMessageModal({ title: t('login.loginFailedTitle'), message: t('login.loginFailedMessage') });
    } finally {
      setLoading(false);
    }
  };

  return (
    <KeyboardAvoidingView 
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      className="flex-1 justify-center items-center bg-slate-50 p-6"
    >
      <View 
        className="w-full max-w-sm bg-white p-8 rounded-[32px] border border-slate-100"
        style={{ shadowColor: '#000', shadowOffset: { width: 0, height: 10 }, shadowOpacity: 0.1, shadowRadius: 15, elevation: 10 }}
      >
        <View className="items-center mb-8">
          <View className="bg-white p-2 rounded-3xl mb-4 border border-slate-100" style={{ shadowColor: '#000', shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.05, shadowRadius: 8, elevation: 2 }}>
            <Image 
              source={require('../assets/images/island_tower_logo.jpg')} 
              style={{ width: 90, height: 90, borderRadius: 16 }} 
              resizeMode="contain" 
            />
          </View>
          <Text className="text-3xl font-black text-slate-900 text-center tracking-tight">
            ISLAND TOWER
          </Text>
          <Text className="text-slate-500 mt-2 text-center font-medium">
            {selectedRole === 'ADMIN' ? t('login.portalLabel_admin') : selectedRole === 'DRIVER' ? t('login.portalLabel_driver') : t('login.portalLabel_foreman')}
          </Text>
        </View>

        <View className="space-y-5">
          <View className="flex-row bg-slate-100 p-1 rounded-2xl mb-2">
            <TouchableOpacity 
              className={`flex-1 py-3 rounded-xl flex-row justify-center items-center ${selectedRole === 'FOREMAN' ? 'bg-white' : ''}`}
              style={selectedRole === 'FOREMAN' ? { shadowColor: '#000', shadowOffset: { width: 0, height: 1 }, shadowOpacity: 0.05, shadowRadius: 2, elevation: 2 } : {}}
              onPress={() => handleRoleToggle('FOREMAN')}
              disabled={roleLoading}
            >
              {roleLoading && selectedRole !== 'FOREMAN' ? (
                <ActivityIndicator size="small" color="#64748b" />
              ) : (
                <Text className={`font-bold ${selectedRole === 'FOREMAN' ? 'text-slate-900' : 'text-slate-500'}`}>{t('login.roleForeman')}</Text>
              )}
            </TouchableOpacity>
            <TouchableOpacity
              className={`flex-1 py-3 rounded-xl flex-row justify-center items-center ${selectedRole === 'DRIVER' ? 'bg-white' : ''}`}
              style={selectedRole === 'DRIVER' ? { shadowColor: '#000', shadowOffset: { width: 0, height: 1 }, shadowOpacity: 0.05, shadowRadius: 2, elevation: 2 } : {}}
              onPress={() => handleRoleToggle('DRIVER')}
              disabled={roleLoading}
            >
              {roleLoading && selectedRole !== 'DRIVER' ? (
                <ActivityIndicator size="small" color="#64748b" />
              ) : (
                <Text className={`font-bold ${selectedRole === 'DRIVER' ? 'text-slate-900' : 'text-slate-500'}`}>{t('login.roleDriver')}</Text>
              )}
            </TouchableOpacity>
            <TouchableOpacity
              className={`flex-1 py-3 rounded-xl flex-row justify-center items-center ${selectedRole === 'ADMIN' ? 'bg-white' : ''}`}
              style={selectedRole === 'ADMIN' ? { shadowColor: '#000', shadowOffset: { width: 0, height: 1 }, shadowOpacity: 0.05, shadowRadius: 2, elevation: 2 } : {}}
              onPress={() => handleRoleToggle('ADMIN')}
              disabled={roleLoading}
            >
              {roleLoading && selectedRole !== 'ADMIN' ? (
                <ActivityIndicator size="small" color="#64748b" />
              ) : (
                <Text className={`font-bold ${selectedRole === 'ADMIN' ? 'text-slate-900' : 'text-slate-500'}`}>{t('login.roleAdmin')}</Text>
              )}
            </TouchableOpacity>
          </View>

          <View>
            <Text className="text-slate-500 mb-2 font-semibold text-xs uppercase tracking-wider">{t('login.username')}</Text>
            <TextInput
              className="w-full bg-white border border-slate-200 rounded-2xl p-4 text-slate-900 placeholder:text-slate-400 font-medium"
              placeholder={t('login.usernamePlaceholder')}
              placeholderTextColor="#94a3b8"
              value={username}
              onChangeText={setUsername}
              autoCapitalize="none"
              editable={!loading}
            />
          </View>
          
          <View className="mt-4">
            <Text className="text-slate-500 mb-2 font-semibold text-xs uppercase tracking-wider">{t('login.password')}</Text>
            <View className="w-full bg-white border border-slate-200 rounded-2xl flex-row items-center pr-4">
              <TextInput
                className="flex-1 p-4 text-slate-900 placeholder:text-slate-400 font-medium"
                placeholder={t('login.passwordPlaceholder')}
                placeholderTextColor="#94a3b8"
                value={password}
                onChangeText={setPassword}
                secureTextEntry={!showPassword}
                editable={!loading}
              />
              <TouchableOpacity 
                onPress={() => setShowPassword(!showPassword)}
                className="p-2 -mr-2 active:opacity-60"
              >
                {showPassword ? (
                  <EyeOff size={20} color="#94a3b8" />
                ) : (
                  <Eye size={20} color="#94a3b8" />
                )}
              </TouchableOpacity>
            </View>
          </View>

          <TouchableOpacity 
            className={`w-full bg-[#1e3a8a] active:opacity-80 rounded-2xl p-4 mt-8 items-center flex-row justify-center ${loading ? 'opacity-70' : ''}`}
            style={{ shadowColor: '#1e3a8a', shadowOffset: { width: 0, height: 10 }, shadowOpacity: 0.2, shadowRadius: 15, elevation: 8 }}
            onPress={handleLogin}
            disabled={loading}
          >
            {loading ? (
              <ActivityIndicator color="white" />
            ) : (
              <Text className="text-white font-bold text-lg">{t('login.signIn')}</Text>
            )}
          </TouchableOpacity>
        </View>
      </View>

      <View className="items-center mt-6">
        <Text className="text-slate-400 text-xs font-medium">{t('login.needHelp')}</Text>
        <View className="flex-row items-center mt-1.5">
          <TouchableOpacity onPress={() => Linking.openURL('tel:+971526605909')}>
            <Text className="text-[#1e3a8a] font-bold text-xs">+971 52 660 5909</Text>
          </TouchableOpacity>
          <Text className="text-slate-300 mx-2">|</Text>
          <TouchableOpacity onPress={() => Linking.openURL('tel:+971547714315')}>
            <Text className="text-[#1e3a8a] font-bold text-xs">+971 54 771 4315</Text>
          </TouchableOpacity>
        </View>
      </View>
      <MessageModal content={messageModal} onDismiss={() => setMessageModal(null)} />
    </KeyboardAvoidingView>
  );
}
