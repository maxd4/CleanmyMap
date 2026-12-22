import "server-only";
import type { PresidentialEnvironmentalCorpus } from "./presidential-environmental-types";
import { candidateRecords, electionRecords } from "./presidential-election-records";
import { commitmentRecords } from "./presidential-commitment-records";

export const PRESIDENTIAL_ENVIRONMENTAL_CORPUS: PresidentialEnvironmentalCorpus = {
  elections: electionRecords,
  candidates: candidateRecords,
  commitments: commitmentRecords,
};
