import AsyncStorage from '@react-native-async-storage/async-storage';
import { useRouter } from 'expo-router';
import { useEffect, useState } from 'react';

export default function IndexScreen() {
  const router = useRouter();
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const checkLogin = async () => {
      const token = await AsyncStorage.getItem('token');
      if (token) {
        router.replace('/jobcards'); // ou a tela que quiser
      } else {
        router.replace('/login');
      }
      setLoading(false);
    };
    checkLogin();
  }, []);

  if (loading) return null; // ou um loading spinner
  return null;
}
