import {
  ArrowLeftRight,
  Handshake,
  MapPin,
  Megaphone,
  Users,
  PackageSearch,
  Workflow,
  Trophy,
  ClipboardCheck,
  Scale,
  ListOrdered,
  type LucideIcon,
} from "lucide-react";
import type { ChatChannelType } from "@/lib/chat/channels";
import type { ChatTopicId } from "@/lib/chat/topics";

export type ChatTopicDefinition = {
  id: ChatTopicId;
  label: string;
  labelEn?: string;
  description: string;
  descriptionEn?: string;
  starterPrompt: string;
  starterPromptEn?: string;
  icon: LucideIcon;
  accentClassName: string;
};

export const CHAT_TOPIC_DEFINITIONS: Record<ChatChannelType, ChatTopicDefinition[]> = {
  community: [
    {
      id: "relais_associatif",
      label: "Relais associatif",
      description: "Coordination entre associations et relais locaux.",
      starterPrompt:
        "Besoin de relais associatif : j'organise une action et je cherche une association relais.",
      icon: Megaphone,
      accentClassName: "text-pink-500",
    },
    {
      id: "appel_aux_benevoles",
      label: "Appel aux bénévoles",
      description: "Mobilisation rapide pour un cleanup ou une mission.",
      starterPrompt:
        "Appel aux bénévoles : il me manque du monde pour le prochain cleanup.",
      icon: Users,
      accentClassName: "text-rose-500",
    },
    {
      id: "demande_diffusion",
      label: "Demande de diffusion",
      description: "Relayer une annonce ou un message utile.",
      starterPrompt:
        "Demande de diffusion : merci de relayer cette annonce auprès des membres concernés.",
      icon: Megaphone,
      accentClassName: "text-pink-500",
    },
    {
      id: "besoin_ressources",
      label: "Besoin de ressources",
      description: "Matériel, outils ou compétences à réunir.",
      starterPrompt:
        "Besoin de ressources : je cherche du matériel, des outils ou des compétences pour cette action.",
      icon: PackageSearch,
      accentClassName: "text-rose-500",
    },
    {
      id: "coordination_secteur",
      label: "Coordination de secteur",
      description: "Organisation locale et suivi de terrain.",
      starterPrompt:
        "Coordination de secteur : voici l'organisation locale à mettre en place sur mon territoire.",
      icon: Workflow,
      accentClassName: "text-pink-500",
    },
    {
      id: "spogomi",
      label: "SPOGOMI",
      labelEn: "SPOGOMI",
      description: "Événements, équipes et bénévolat",
      descriptionEn: "Events, teams and volunteering",
      starterPrompt:
        "SPOGOMI : je cherche des informations sur un événement, une équipe ou une mission bénévole.",
      starterPromptEn:
        "SPOGOMI: I am looking for information about an event, a team or a volunteering mission.",
      icon: Trophy,
      accentClassName: "text-amber-500",
    },
    {
      id: "evenements_associatifs",
      label: "Événements associatifs",
      labelEn: "Association events",
      description: "Découvrir les actions associatives validées et leurs informations pratiques.",
      descriptionEn: "Discover approved association actions and their practical information.",
      starterPrompt:
        "Événements associatifs : je souhaite découvrir une action validée ou poser une question pratique.",
      starterPromptEn:
        "Association events: I would like to discover an approved action or ask a practical question.",
      icon: ClipboardCheck,
      accentClassName: "text-emerald-500",
    },
  ],
  dm: [],
  admin_elu: [
    {
      id: "arbitrages",
      label: "Arbitrages",
      labelEn: "Trade-offs",
      description: "Comparer des options et expliciter un arbitrage.",
      descriptionEn: "Compare options and make a trade-off explicit.",
      starterPrompt: "Arbitrage : voici les options et le choix à instruire.",
      starterPromptEn: "Trade-off: here are the options and the choice to assess.",
      icon: Scale,
      accentClassName: "text-violet-500",
    },
    {
      id: "priorites",
      label: "Priorités",
      labelEn: "Priorities",
      description: "Ordonner les sujets selon leur urgence et leur impact.",
      descriptionEn: "Order topics by urgency and impact.",
      starterPrompt: "Priorités : voici les sujets à ordonner et les critères proposés.",
      starterPromptEn: "Priorities: here are the topics to order and the proposed criteria.",
      icon: ListOrdered,
      accentClassName: "text-indigo-500",
    },
    {
      id: "suivi_decisions",
      label: "Suivi des décisions",
      labelEn: "Decision follow-up",
      description: "Suivre l'exécution d'une décision et les prochaines étapes.",
      descriptionEn: "Follow the execution of a decision and its next steps.",
      starterPrompt: "Suivi des décisions : voici l'avancement et le prochain point à traiter.",
      starterPromptEn: "Decision follow-up: here is the progress and the next point to address.",
      icon: ClipboardCheck,
      accentClassName: "text-sky-500",
    },
    {
      id: "coordination_institutionnelle",
      label: "Coordination institutionnelle",
      labelEn: "Institutional coordination",
      description: "Coordonner élus, administration et partenaires autour d'un sujet.",
      descriptionEn: "Coordinate elected officials, administration and partners around a topic.",
      starterPrompt: "Coordination institutionnelle : voici les acteurs, le contexte et le relais attendu.",
      starterPromptEn: "Institutional coordination: here are the stakeholders, context and expected relay.",
      icon: Handshake,
      accentClassName: "text-emerald-500",
    },
  ],
  territory: [
    {
      id: "mon_territoire",
      label: "Mon territoire",
      description: "Un point local sur votre zone directe.",
      starterPrompt:
        "Mon territoire : voici un point local à partager sur mon secteur.",
      icon: MapPin,
      accentClassName: "text-amber-500",
    },
    {
      id: "territoires_voisins",
      label: "Territoires voisins",
      description: "Coordination avec les zones limitrophes.",
      starterPrompt:
        "Territoires voisins : j'ai besoin d'un relais sur les communes ou quartiers limitrophes.",
      icon: ArrowLeftRight,
      accentClassName: "text-sky-500",
    },
  ],
  bug_report: [],
  action: [],
};
