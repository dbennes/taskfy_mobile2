import AsyncStorage from '@react-native-async-storage/async-storage';
import { fetchJobcards, fetchJobcardManpowers } from '../services/api';

export async function syncAllJobcardDetails(onProgress?: (current: number, total: number) => void) {
  try {
    const jobcards = await fetchJobcards();
    // Filtra apenas os jobcards com status diferente de NO CHECKED/NOT CHECKED
    const filteredJobcards = jobcards.filter(
      (jc: any) =>
        jc.jobcard_status !== "NO CHECKED" &&
        jc.jobcard_status !== "NOT CHECKED"
    );
    const total = filteredJobcards.length;
    let current = 0;
    for (const jc of filteredJobcards) {
      const jobcardNumber = jc.job_card_number;
      try {
        const details = await fetchJobcardManpowers(jobcardNumber);
        await AsyncStorage.setItem(
          `jobcard_manpowers_${jobcardNumber}`,
          JSON.stringify(details)
        );
      } catch (err) {
        // Ignora erro individual
      }
      current++;
      if (onProgress) onProgress(current, total);
    }
  } catch (err) {
    throw err;
  }
}