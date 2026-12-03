import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Gamepad2, Brain, Globe2, BookOpen, Sparkles, Clock, Play, Pause,
  RotateCcw, CheckCircle2, XCircle, Award, ArrowRight, ChevronRight,
  Info, Lightbulb, Tag, Flame, ShieldCheck, Layers, HelpCircle,
  Check, RefreshCw, Star, Compass, Heart, AlertCircle, Loader2,
  Hourglass, Zap
} from 'lucide-react';
import { playZoneApi } from '../services/api';
import { StatePanel } from '../components/common/StatePanel';

// ==========================================
// Types and Constants
// ==========================================

export type PlayCategory = 'brain-games' | 'gk-arena' | 'study-quest' | 'my-interests';

export const AVAILABLE_INTERESTS = [
  'Gaming', 'Cricket', 'Football', 'Movies',
  'Music', 'Animals', 'Technology', 'Space',
  'Science', 'Robotics'
];

interface PlaySession {
  startTime: number;
  elapsedSeconds: number;
  isRunning: boolean;
  completedRounds: number;
  pointsEarned: number;
}

export interface QuotaState {
  quotaFinishedAt: number | null; // Epoch ms when 15m was reached
  nextRefreshAt: number | null;    // Epoch ms when quota will automatically replenish
  cooldownSeconds: number;         // Replenishment cooldown duration in seconds
}

export interface PlayZoneQuestion {
  id: string;
  category?: string;
  topic?: string;
  interestTag?: string;
  question: string;
  options: string[];
  correct: number;
  hint?: string;
  explanation: string;
  isAiGenerated?: boolean;
}

const SESSION_STORAGE_KEY = 'eduflow_playzone_session';
const INTERESTS_STORAGE_KEY = 'eduflow_student_interests';
const STATS_STORAGE_KEY = 'eduflow_playzone_stats';
const LAST_LEARNING_KEY = 'eduflow_last_learning_location';
const ANSWERED_QUESTIONS_KEY = 'eduflow_playzone_answered_ids';
const QUOTA_STORAGE_KEY = 'eduflow_playzone_quota_state';
const TARGET_SECONDS = 15 * 60; // 900s = 15 minutes
const DEFAULT_COOLDOWN_SECONDS = 30 * 60; // 1800s = 30 minutes replenishment cooldown

// ==========================================
// Multi-Themed Brain Games Memory Decks
// ==========================================

interface MemoryTheme {
  id: string;
  name: string;
  badge: string;
  icons: Array<{ id: string; symbol: string; label: string }>;
}

const MEMORY_THEMES: MemoryTheme[] = [
  {
    id: 'ai-tech',
    name: 'AI & Neural Systems',
    badge: 'CYBER TECH',
    icons: [
      { id: 'binary', symbol: '0101', label: 'Binary Code' },
      { id: 'python', symbol: '🐍', label: 'Python Script' },
      { id: 'quantum', symbol: '⚛️', label: 'Quantum Qubit' },
      { id: 'neural', symbol: '🧠', label: 'Neural Node' },
      { id: 'database', symbol: '🗄️', label: 'Database' },
      { id: 'robot', symbol: '🤖', label: 'Autonomous AI' },
      { id: 'cloud', symbol: '☁️', label: 'Cloud Mesh' },
      { id: 'shield', symbol: '🛡️', label: 'Crypto Shield' },
    ]
  },
  {
    id: 'space-cosmos',
    name: 'Cosmos & Astronomy',
    badge: 'DEEP SPACE',
    icons: [
      { id: 'saturn', symbol: '🪐', label: 'Ringed Saturn' },
      { id: 'galaxy', symbol: '🌌', label: 'Spiral Galaxy' },
      { id: 'supernova', symbol: '🌟', label: 'Supernova' },
      { id: 'comet', symbol: '☄️', label: 'Fast Comet' },
      { id: 'telescope', symbol: '🔭', label: 'Space Scope' },
      { id: 'satellite', symbol: '🛰️', label: 'Orbit Probe' },
      { id: 'rocket', symbol: '🚀', label: 'Apollo Rocket' },
      { id: 'blackhole', symbol: '🕳️', label: 'Black Hole' },
    ]
  },
  {
    id: 'nature-wild',
    name: 'Fauna & Planet Earth',
    badge: 'NATURE REALM',
    icons: [
      { id: 'dolphin', symbol: '🐬', label: 'Ocean Dolphin' },
      { id: 'falcon', symbol: '🦅', label: 'Sky Falcon' },
      { id: 'lion', symbol: '🦁', label: 'Royal Lion' },
      { id: 'butterfly', symbol: '🦋', label: 'Monarch' },
      { id: 'volcano', symbol: '🌋', label: 'Magma Volcano' },
      { id: 'ocean', symbol: '🌊', label: 'Tidal Wave' },
      { id: 'glacier', symbol: '❄️', label: 'Polar Ice' },
      { id: 'flora', symbol: '🌿', label: 'Living Flora' },
    ]
  },
  {
    id: 'science-discovery',
    name: 'Scientific Horizons',
    badge: 'DISCOVERY LAB',
    icons: [
      { id: 'dna', symbol: '🧬', label: 'DNA Helix' },
      { id: 'microscope', symbol: '🔬', label: 'Microscope' },
      { id: 'atom', symbol: '🧪', label: 'Synthesis' },
      { id: 'photon', symbol: '💡', label: 'Photon Light' },
      { id: 'magnet', symbol: '🧲', label: 'Magnetic Flux' },
      { id: 'solar', symbol: '☀️', label: 'Solar Fusion' },
      { id: 'crystal', symbol: '💎', label: 'Nanocrystal' },
      { id: 'spark', symbol: '⚡', label: 'Electrodynamics' },
    ]
  },
  {
    id: 'arcade-gaming',
    name: 'Retro Arcade & Lore',
    badge: 'PIXEL ZONE',
    icons: [
      { id: 'arcade', symbol: '🕹️', label: 'Retro Stick' },
      { id: 'sword', symbol: '⚔️', label: 'Mythic Blade' },
      { id: 'heart', symbol: '❤️', label: 'Extra Life' },
      { id: 'dice', symbol: '🎲', label: 'Critical Roll' },
      { id: 'trophy', symbol: '🏆', label: 'Grand Trophy' },
      { id: 'vr', symbol: '🥽', label: 'VR Headset' },
      { id: 'potion', symbol: '🧪', label: 'Mana Flask' },
      { id: 'star', symbol: '⭐', label: 'Super Star' },
    ]
  }
];

// ==========================================
// Rich Starter Pools for Offline / Instant Zero-Lag Play
// ==========================================

const INITIAL_GK_QUESTIONS: PlayZoneQuestion[] = [
  {
    id: 'gk-1',
    category: 'Geography',
    question: 'Which is the largest desert in the world by area?',
    options: ['Sahara Desert', 'Antarctic Desert', 'Gobi Desert', 'Arabian Desert'],
    correct: 1,
    hint: 'Think polar! A desert is technically defined by low precipitation, not temperature.',
    explanation: 'The Antarctic Polar Desert is the largest desert on Earth, spanning over 14 million square kilometers.'
  },
  {
    id: 'gk-2',
    category: 'Space',
    question: 'Which planet in our solar system has the most confirmed natural moons as of 2024?',
    options: ['Jupiter', 'Saturn', 'Neptune', 'Uranus'],
    correct: 1,
    hint: 'Known for its magnificent planetary ring system.',
    explanation: 'Saturn leads with over 146 confirmed moons, following recent discoveries by astronomers.'
  },
  {
    id: 'gk-3',
    category: 'Science',
    question: 'What is the most abundant chemical element in the observable universe?',
    options: ['Oxygen', 'Helium', 'Hydrogen', 'Carbon'],
    correct: 2,
    hint: 'It is the first element on the periodic table with atomic number 1.',
    explanation: 'Hydrogen accounts for roughly 75% of all normal baryonic matter in the cosmos.'
  },
  {
    id: 'gk-4',
    category: 'Technology',
    question: 'In computer networking, what does the protocol acronym "DNS" stand for?',
    options: ['Data Network Server', 'Dynamic Name Standard', 'Domain Name System', 'Digital Node Service'],
    correct: 2,
    hint: 'It functions like the phonebook of the internet, translating domain names to IP addresses.',
    explanation: 'Domain Name System translates human-friendly URLs (like eduflow.org) to numeric IP addresses.'
  },
  {
    id: 'gk-5',
    category: 'Sports',
    question: 'In international football (soccer), which country has won the most FIFA Men\'s World Cup titles?',
    options: ['Germany', 'Argentina', 'Italy', 'Brazil'],
    correct: 3,
    hint: 'The iconic Seleção who wear canary yellow jerseys.',
    explanation: 'Brazil holds the record with 5 FIFA World Cup victories (1958, 1962, 1970, 1994, 2002).'
  },
  {
    id: 'gk-6',
    category: 'History',
    question: 'Who was the first woman to win a Nobel Prize, and the only person to win in two scientific fields?',
    options: ['Ada Lovelace', 'Marie Curie', 'Rosalind Franklin', 'Dorothy Hodgkin'],
    correct: 1,
    hint: 'She discovered radium and polonium.',
    explanation: 'Marie Curie won Nobel Prizes in Physics (1903) and Chemistry (1911).'
  },
  {
    id: 'gk-7',
    category: 'Oceanography',
    question: 'What is the deepest known oceanic trench on Earth?',
    options: ['Puerto Rico Trench', 'Java Trench', 'Mariana Trench', 'Tonga Trench'],
    correct: 2,
    hint: 'The Challenger Deep is located at its southern end, dropping down almost 11 kilometers.',
    explanation: 'The Mariana Trench reaches a depth of approximately 10,994 meters (36,070 ft) in the western Pacific.'
  },
  {
    id: 'gk-8',
    category: 'Inventions',
    question: 'Who is credited with inventing the World Wide Web in 1989 while working at CERN?',
    options: ['Steve Jobs', 'Tim Berners-Lee', 'Vint Cerf', 'Marc Andreessen'],
    correct: 1,
    hint: 'A British scientist who released the first web browser and HTTP protocol.',
    explanation: 'Sir Tim Berners-Lee invented the World Wide Web in 1989 to facilitate automated information-sharing.'
  },
  {
    id: 'gk-9',
    category: 'Biology',
    question: 'Which organelle is often referred to as the powerhouse of eukaryotic cells?',
    options: ['Endoplasmic Reticulum', 'Golgi Apparatus', 'Mitochondria', 'Ribosome'],
    correct: 2,
    hint: 'Responsible for producing ATP via cellular respiration.',
    explanation: 'Mitochondria generate most of the chemical energy needed to power the cell\'s biochemical reactions.'
  },
  {
    id: 'gk-10',
    category: 'Art & Culture',
    question: 'Which Dutch post-impressionist master painted "The Starry Night" in 1889?',
    options: ['Claude Monet', 'Vincent van Gogh', 'Pablo Picasso', 'Rembrandt'],
    correct: 1,
    hint: 'Painted from the east-facing window of his asylum room at Saint-Rémy-de-Provence.',
    explanation: 'Vincent van Gogh painted "The Starry Night" depicting a swirling, turbulent night sky.'
  },
  {
    id: 'gk-11',
    category: 'Astronomy',
    question: 'What type of astronomical object is Sagittarius A* at the center of the Milky Way?',
    options: ['Pulsar', 'Supermassive Black Hole', 'Neutron Star', 'Quasar'],
    correct: 1,
    hint: 'Has a mass equivalent to approximately 4.3 million times that of our Sun.',
    explanation: 'Sagittarius A* is a supermassive black hole around which our entire galaxy rotates.'
  },
  {
    id: 'gk-12',
    category: 'Geography',
    question: 'Which river is widely recognized as the largest river in South America by water discharge?',
    options: ['Paraná River', 'Amazon River', 'Orinoco River', 'Magdalena River'],
    correct: 1,
    hint: 'Flows through dense tropical rainforests and discharges roughly 20% of the world\'s river flow.',
    explanation: 'The Amazon River carries more water than the next seven largest rivers combined.'
  }
];

const INITIAL_STUDY_QUEST_QUESTIONS: PlayZoneQuestion[] = [
  {
    id: 'sq-1',
    topic: 'Algorithm Analysis',
    question: 'What is the worst-case time complexity of searching for an element in a balanced Binary Search Tree (AVL / Red-Black)?',
    options: ['O(1)', 'O(log N)', 'O(N)', 'O(N log N)'],
    correct: 1,
    hint: 'Balanced tree height remains proportional to the logarithm of the number of nodes.',
    explanation: 'Because balanced BSTs maintain a height of O(log N), lookup, insertion, and deletion always take O(log N).'
  },
  {
    id: 'sq-2',
    topic: 'Data Structures',
    question: 'Which data structure operates on a First-In, First-Out (FIFO) access policy?',
    options: ['Stack', 'Queue', 'Max Heap', 'Priority Queue'],
    correct: 1,
    hint: 'Think of standing in a physical checkout line.',
    explanation: 'A Queue processes elements strictly FIFO: items added first are dequeued first.'
  },
  {
    id: 'sq-3',
    topic: 'Computer Architecture',
    question: 'Which computer memory hierarchy level offers the fastest access latency for the processor?',
    options: ['L1 CPU Cache', 'Main RAM (DDR5)', 'NVMe SSD Storage', 'L3 Shared Cache'],
    correct: 0,
    hint: 'Located physically closest inside the CPU execution core.',
    explanation: 'L1 CPU Cache is the fastest tier, with access times typically under ~1 nanosecond.'
  },
  {
    id: 'sq-4',
    topic: 'Software Design',
    question: 'In object-oriented programming, what principle states that derived classes must be substitutable for their base classes?',
    options: ['Single Responsibility Principle', 'Open-Closed Principle', 'Liskov Substitution Principle', 'Dependency Inversion'],
    correct: 2,
    hint: 'The "L" in SOLID design principles.',
    explanation: 'Liskov Substitution Principle ensures subclasses extend base class behavior without violating contracts.'
  },
  {
    id: 'sq-5',
    topic: 'Operating Systems',
    question: 'What condition occurs when two or more concurrent processes are unable to proceed because each is waiting for the other to release a lock?',
    options: ['Thrashing', 'Deadlock', 'Starvation', 'Context Switching'],
    correct: 1,
    hint: 'Requires mutual exclusion, hold-and-wait, no preemption, and circular wait (Coffman conditions).',
    explanation: 'Deadlock is a state where concurrent threads are permanently blocked waiting for resources held by each other.'
  },
  {
    id: 'sq-6',
    topic: 'Networking',
    question: 'At which layer of the OSI model does the TCP (Transmission Control Protocol) operate?',
    options: ['Network Layer (Layer 3)', 'Transport Layer (Layer 4)', 'Data Link Layer (Layer 2)', 'Session Layer (Layer 5)'],
    correct: 1,
    hint: 'Responsible for end-to-end communication, packet ordering, and flow control.',
    explanation: 'TCP is a Transport Layer (Layer 4) protocol providing reliable, ordered delivery of byte streams.'
  },
  {
    id: 'sq-7',
    topic: 'Algorithms',
    question: 'Which sorting algorithm achieves an optimal worst-case time complexity of O(N log N) using a divide-and-conquer paradigm?',
    options: ['Bubble Sort', 'Merge Sort', 'Quick Sort with naive pivot', 'Insertion Sort'],
    correct: 1,
    hint: 'Divides the array in halves, recursively sorts them, and merges the sorted halves.',
    explanation: 'Merge Sort consistently guarantees O(N log N) time in all cases (best, average, and worst).'
  },
  {
    id: 'sq-8',
    topic: 'Database Systems',
    question: 'In relational databases, what does the "I" in the ACID transaction properties represent?',
    options: ['Integrity', 'Isolation', 'Immutability', 'Indexing'],
    correct: 1,
    hint: 'Ensures that concurrent execution of transactions results in a state equivalent to serial execution.',
    explanation: 'Isolation prevents transactions from interfering with one another while they are executing concurrently.'
  }
];

const INITIAL_INTEREST_QUESTION_POOL: Record<string, PlayZoneQuestion[]> = {
  Gaming: [
    {
      id: 'int-game-1',
      question: 'In Minecraft, which redstone component is used to introduce an adjustable signal tick delay?',
      options: ['Redstone Comparator', 'Redstone Repeater', 'Observer Block', 'Daylight Detector'],
      correct: 1,
      hint: 'It can be toggled between 1 and 4 redstone ticks (0.1 to 0.4 seconds).',
      explanation: 'Redstone Repeaters amplify signals and introduce configurable delays of 1 to 4 ticks.'
    },
    {
      id: 'int-game-2',
      question: 'Which legendary game designer created the original Mario, The Legend of Zelda, and Donkey Kong franchises?',
      options: ['Hideo Kojima', 'Shigeru Miyamoto', 'Todd Howard', 'Gabe Newell'],
      correct: 1,
      hint: 'Longtime creative director and executive at Nintendo.',
      explanation: 'Shigeru Miyamoto revolutionized video gaming by designing Donkey Kong, Super Mario Bros, and The Legend of Zelda.'
    },
    {
      id: 'int-game-3',
      question: 'What is the best-selling standalone video game of all time, with over 300 million copies sold?',
      options: ['Grand Theft Auto V', 'Minecraft', 'Tetris (EA)', 'Wii Sports'],
      correct: 1,
      hint: 'A voxel sandbox game created originally by Markus "Notch" Persson in 2011.',
      explanation: 'Minecraft holds the record as the best-selling video game in history with over 300 million units sold.'
    },
    {
      id: 'int-game-4',
      question: 'In competitive esports, what does the acronym "APM" measure for a player?',
      options: ['Average Power Metric', 'Actions Per Minute', 'Attack Power Multiplier', 'Automated Path Mechanism'],
      correct: 1,
      hint: 'Frequently tracked in real-time strategy games like StarCraft II.',
      explanation: 'Actions Per Minute (APM) measures how many commands or clicks a pro player executes every minute.'
    }
  ],
  Cricket: [
    {
      id: 'int-crick-1',
      question: 'Who holds the record for scoring 100 international centuries in cricket history?',
      options: ['Virat Kohli', 'Ricky Ponting', 'Sachin Tendulkar', 'Brian Lara'],
      correct: 2,
      hint: 'Affectionately known around the world as the "Master Blaster".',
      explanation: 'Sachin Tendulkar scored 51 Test centuries and 49 ODI centuries, totaling a record 100 international tons.'
    },
    {
      id: 'int-crick-2',
      question: 'What is the maximum number of overs an individual bowler can deliver in a standard T20 international match?',
      options: ['5 overs', '4 overs', '3 overs', '6 overs'],
      correct: 1,
      hint: 'Exactly one-fifth of the 20-over innings.',
      explanation: 'In 20-over cricket, each bowler is restricted to a maximum allocation of 4 overs.'
    },
    {
      id: 'int-crick-3',
      question: 'In cricket terminology, what is a delivery called that pitches on leg stump and spins away towards the off side for a right-handed batsman?',
      options: ['Googly', 'Leg Break', 'Off Break', 'Carrom Ball'],
      correct: 1,
      hint: 'The standard stock delivery of a right-arm leg-spin bowler like Shane Warne.',
      explanation: 'A Leg Break turns from the leg side towards the off side away from a right-handed batsman.'
    },
    {
      id: 'int-crick-4',
      question: 'Which historic cricket ground in London is traditionally celebrated as the "Home of Cricket"?',
      options: ['The Oval', 'Edgbaston', 'Lord\'s', 'Old Trafford'],
      correct: 2,
      hint: 'Home to the MCC and features the famous Father Time weather vane.',
      explanation: 'Lord\'s Cricket Ground in St John\'s Wood, London, was founded in 1814 and is known as the Home of Cricket.'
    }
  ],
  Football: [
    {
      id: 'int-foot-1',
      question: 'Which prestigious annual award is presented by France Football to the best performing player in the world?',
      options: ['Golden Boot', 'Ballon d\'Or', 'Puskás Award', 'FIFA The Best'],
      correct: 1,
      hint: 'Translates to "Golden Ball" in French.',
      explanation: 'The Ballon d\'Or is the sport\'s most esteemed individual trophy, established in 1956.'
    },
    {
      id: 'int-foot-2',
      question: 'Which football club has won the UEFA Champions League / European Cup the most times in history?',
      options: ['AC Milan', 'Bayern Munich', 'Real Madrid', 'Liverpool'],
      correct: 2,
      hint: 'The Spanish powerhouse having lifted the trophy 15 times.',
      explanation: 'Real Madrid leads European club football with a record 15 European Cup / Champions League titles.'
    },
    {
      id: 'int-foot-3',
      question: 'What is the regulatory distance from the penalty spot to the goal line in association football?',
      options: ['10 yards', '12 yards (36 feet)', '14 yards', '15 yards'],
      correct: 1,
      hint: 'Exactly 11 meters or 12 yards.',
      explanation: 'The penalty spot is positioned exactly 12 yards (10.97 meters) from the midpoint between goalposts.'
    }
  ],
  Technology: [
    {
      id: 'int-tech-1',
      question: 'Who is widely recognized as the world\'s first computer programmer for writing an algorithm for the Analytical Engine?',
      options: ['Alan Turing', 'Ada Lovelace', 'Grace Hopper', 'Charles Babbage'],
      correct: 1,
      hint: 'Daughter of Lord Byron, who collaborated with Charles Babbage in 1843.',
      explanation: 'Ada Lovelace recognized that Babbage\'s engine could process symbols and wrote the first Bernoulli number algorithm.'
    },
    {
      id: 'int-tech-2',
      question: 'What open-source operating system kernel did Linus Torvalds announce to the world in August 1991?',
      options: ['FreeBSD', 'Linux', 'Minix', 'GNU Hurd'],
      correct: 1,
      hint: 'Its mascot is Tux the penguin.',
      explanation: 'Linus Torvalds released the Linux kernel in 1991 as a free alternative to Minix.'
    },
    {
      id: 'int-tech-3',
      question: 'What semiconductor principle states that the number of transistors on a microchip doubles roughly every two years?',
      options: ['Metcalfe\'s Law', 'Moore\'s Law', 'Amdahl\'s Law', 'Shannon\'s Law'],
      correct: 1,
      hint: 'Formulated by Intel co-founder Gordon Moore in 1965.',
      explanation: 'Moore\'s Law predicted the exponential growth of microchip density that powered modern computing.'
    }
  ],
  Space: [
    {
      id: 'int-space-1',
      question: 'Which NASA space telescope, launched on Christmas Day 2021, orbits around the Sun at the second Lagrange point (L2)?',
      options: ['Hubble Space Telescope', 'James Webb Space Telescope', 'Spitzer Telescope', 'Kepler Observatory'],
      correct: 1,
      hint: 'It features an 18-segment gold-plated hexagonal beryllium mirror.',
      explanation: 'The James Webb Space Telescope (JWST) observes the early cosmos in deep infrared from 1.5 million km away at Sun-Earth L2.'
    },
    {
      id: 'int-space-2',
      question: 'What is the boundary around a black hole beyond which no light or information can escape called?',
      options: ['Ergosphere', 'Event Horizon', 'Photon Sphere', 'Accretion Disk'],
      correct: 1,
      hint: 'The point of no return where escape velocity equals the speed of light.',
      explanation: 'The event horizon marks the mathematical threshold where gravity prevents even light from escaping.'
    },
    {
      id: 'int-space-3',
      question: 'Which planet in our solar system has the highest surface temperature, despite not being closest to the Sun?',
      options: ['Mercury', 'Venus', 'Mars', 'Jupiter'],
      correct: 1,
      hint: 'Has a runaway greenhouse effect driven by a dense carbon dioxide atmosphere.',
      explanation: 'Venus reaches scorching surface temperatures of about 465°C (870°F) due to thick CO2 cloud cover.'
    }
  ],
  Movies: [
    {
      id: 'int-mov-1',
      question: 'Which 1999 sci-fi classic introduced the bullet-time visual effect with characters Neo, Trinity, and Morpheus?',
      options: ['Blade Runner', 'The Matrix', 'Inception', 'Terminator 2'],
      correct: 1,
      hint: 'The Wachowskis directed this philosophical film where reality is a simulated construct.',
      explanation: 'The Matrix pioneered 360-degree virtual camera motion and bullet-time cinematography.'
    },
    {
      id: 'int-mov-2',
      question: 'Who directed the 2014 epic sci-fi film "Interstellar", exploring wormholes and gravitational time dilation near Gargantua?',
      options: ['Denis Villeneuve', 'Christopher Nolan', 'Steven Spielberg', 'Ridley Scott'],
      correct: 1,
      hint: 'Also directed Inception, Oppenheimer, and The Dark Knight trilogy.',
      explanation: 'Christopher Nolan directed Interstellar, consulting theoretical physicist Kip Thorne for scientific accuracy.'
    },
    {
      id: 'int-mov-3',
      question: 'Which film won the Academy Award for Best Picture in 2020, becoming the first non-English-language film in history to do so?',
      options: ['Roma', 'Parasite', 'Crouching Tiger, Hidden Dragon', 'Life is Beautiful'],
      correct: 1,
      hint: 'A South Korean black comedy thriller directed by Bong Joon-ho.',
      explanation: 'Parasite made Oscars history in 2020 by winning both Best International Feature and Best Picture.'
    }
  ],
  Music: [
    {
      id: 'int-mus-1',
      question: 'In western music theory, how many semitones (half-steps) make up a standard musical octave?',
      options: ['8', '10', '12', '14'],
      correct: 2,
      hint: 'Count all the white and black keys from C to the next C on a piano.',
      explanation: 'An octave spans 12 semitones in 12-tone equal temperament tuning.'
    },
    {
      id: 'int-mus-2',
      question: 'Which legendary rock band released the iconic 1973 album "The Dark Side of the Moon"?',
      options: ['Led Zeppelin', 'Pink Floyd', 'The Rolling Stones', 'The Who'],
      correct: 1,
      hint: 'Features the famous prism refracting a beam of light on its album cover.',
      explanation: 'Pink Floyd\'s "The Dark Side of the Moon" remained on the Billboard charts for a record 900+ weeks.'
    },
    {
      id: 'int-mus-3',
      question: 'What classical composer wrote his famous Symphony No. 9 ("Ode to Joy") while almost completely deaf?',
      options: ['Wolfgang Amadeus Mozart', 'Ludwig van Beethoven', 'Johann Sebastian Bach', 'Franz Schubert'],
      correct: 1,
      hint: 'Premiered in Vienna in 1824.',
      explanation: 'Beethoven composed his Ninth Symphony in 1824 despite suffering from profound hearing loss.'
    }
  ],
  Animals: [
    {
      id: 'int-anim-1',
      question: 'Which marine mammal is the largest animal ever known to have lived on Earth?',
      options: ['Sperm Whale', 'Blue Whale', 'Giant Megalodon', 'Colossal Squid'],
      correct: 1,
      hint: 'Can reach weights exceeding 150 metric tons and lengths over 30 meters.',
      explanation: 'The Blue Whale is larger than even the biggest sauropod dinosaurs in planetary history.'
    },
    {
      id: 'int-anim-2',
      question: 'Which bird is the fastest member of the animal kingdom, reaching dive speeds exceeding 320 km/h (200 mph)?',
      options: ['Golden Eagle', 'Peregrine Falcon', 'Cheetah', 'Swift'],
      correct: 1,
      hint: 'A bird of prey renowned for its high-speed hunting stoop.',
      explanation: 'The Peregrine Falcon reaches recorded diving speeds over 389 km/h (242 mph).'
    },
    {
      id: 'int-anim-3',
      question: 'How many hearts does an octopus possess to pump blood through its gills and body?',
      options: ['1', '2', '3', '4'],
      correct: 2,
      hint: 'Two branchial hearts pump blood through the gills, while one systemic heart circulates it to the body.',
      explanation: 'An octopus has 3 hearts: two pump blood to the gills, and the third circulates oxygenated blue hemocyanin blood.'
    }
  ],
  Science: [
    {
      id: 'int-sci-1',
      question: 'What is the speed of light in a vacuum (rounded to the nearest thousand km/s)?',
      options: ['150,000 km/s', '300,000 km/s', '500,000 km/s', '1,000,000 km/s'],
      correct: 1,
      hint: 'Exact constant c is 299,792,458 meters per second.',
      explanation: 'Light travels at approximately 300,000 kilometers per second in a vacuum.'
    },
    {
      id: 'int-sci-2',
      question: 'What subatomic particle carries a negative electric charge?',
      options: ['Proton', 'Neutron', 'Electron', 'Positron'],
      correct: 2,
      hint: 'Orbits the atomic nucleus in probabilistic electron clouds.',
      explanation: 'Electrons are fundamental leptons carrying an elementary charge of -1e.'
    },
    {
      id: 'int-sci-3',
      question: 'What temperature on the Celsius scale corresponds to Absolute Zero (0 Kelvin)?',
      options: ['-100.00°C', '-273.15°C', '-459.67°C', '-300.00°C'],
      correct: 1,
      hint: 'The theoretical state where all thermodynamic motion ceases.',
      explanation: 'Absolute Zero is defined as exactly -273.15°C on the Celsius scale.'
    }
  ],
  Robotics: [
    {
      id: 'int-rob-1',
      question: 'In autonomous robotics and computer vision, what does the navigation acronym "SLAM" stand for?',
      options: ['Simultaneous Localization and Mapping', 'Sensor Linkage and Motion', 'System Level Action Matrix', 'Synchronous Laser Angular Measurement'],
      correct: 0,
      hint: 'The computational problem of constructing a map of an unknown environment while tracking location.',
      explanation: 'SLAM algorithms enable robots and self-driving cars to navigate unexplored spaces.'
    },
    {
      id: 'int-rob-2',
      question: 'What sensory technology uses pulsed laser beams to measure distances and generate high-precision 3D point clouds?',
      options: ['Sonar', 'LiDAR', 'Radar', 'Infrared Photodiode'],
      correct: 1,
      hint: 'Light Detection and Ranging, prominent on autonomous vehicle sensor roofs.',
      explanation: 'LiDAR measures the time of flight of laser pulses to create dense 3D representations of terrain.'
    },
    {
      id: 'int-rob-3',
      question: 'What science fiction author introduced the famous "Three Laws of Robotics" in his 1942 short story "Runaround"?',
      options: ['Arthur C. Clarke', 'Isaac Asimov', 'Philip K. Dick', 'Ray Bradbury'],
      correct: 1,
      hint: 'Author of the Foundation and Robot series.',
      explanation: 'Isaac Asimov formulated the Three Laws of Robotics to govern autonomous ethical behavior.'
    }
  ]
};

// ==========================================
// PlayZone Component
// ==========================================

export const PlayZonePage: React.FC = () => {
  const navigate = useNavigate();

  // Active Category
  const [activeCategory, setActiveCategory] = useState<PlayCategory>('brain-games');

  // Student Selected Interests
  const [selectedInterests, setSelectedInterests] = useState<string[]>(() => {
    try {
      const stored = localStorage.getItem(INTERESTS_STORAGE_KEY);
      if (stored) {
        const parsed = JSON.parse(stored);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch {}
    return ['Gaming', 'Technology', 'Space'];
  });
  const [isEditingInterests, setIsEditingInterests] = useState(false);

  // 15-Minute Target Quota & Replenishment Cooldown State
  const [quotaState, setQuotaState] = useState<QuotaState>(() => {
    try {
      const stored = localStorage.getItem(QUOTA_STORAGE_KEY);
      if (stored) {
        const parsed: QuotaState = JSON.parse(stored);
        if (parsed.nextRefreshAt && Date.now() >= parsed.nextRefreshAt) {
          // Cooldown finished while away, immediately clear quota lock
          localStorage.removeItem(QUOTA_STORAGE_KEY);
          sessionStorage.removeItem(SESSION_STORAGE_KEY);
          return {
            quotaFinishedAt: null,
            nextRefreshAt: null,
            cooldownSeconds: parsed.cooldownSeconds || DEFAULT_COOLDOWN_SECONDS
          };
        }
        return parsed;
      }
    } catch {}
    return {
      quotaFinishedAt: null,
      nextRefreshAt: null,
      cooldownSeconds: DEFAULT_COOLDOWN_SECONDS
    };
  });

  const [now, setNow] = useState<number>(Date.now());
  const [showQuotaRefreshedToast, setShowQuotaRefreshedToast] = useState(false);
  const [isCooldownSettingsOpen, setIsCooldownSettingsOpen] = useState(false);

  // 15-Minute Target Session State
  const [session, setSession] = useState<PlaySession>(() => {
    try {
      const quotaStored = localStorage.getItem(QUOTA_STORAGE_KEY);
      if (quotaStored) {
        const qp: QuotaState = JSON.parse(quotaStored);
        if (qp.nextRefreshAt && Date.now() >= qp.nextRefreshAt) {
          return {
            startTime: Date.now(),
            elapsedSeconds: 0,
            isRunning: true,
            completedRounds: 0,
            pointsEarned: 0
          };
        }
      }
      const stored = sessionStorage.getItem(SESSION_STORAGE_KEY);
      if (stored) {
        return JSON.parse(stored);
      }
    } catch {}
    return {
      startTime: Date.now(),
      elapsedSeconds: 0,
      isRunning: true,
      completedRounds: 0,
      pointsEarned: 0
    };
  });

  const [showSummaryModal, setShowSummaryModal] = useState(false);
  const [reminderDismissed, setReminderDismissed] = useState(false);

  // Read previous learning location
  const previousLearningLocation = useMemo(() => {
    try {
      const stored = localStorage.getItem(LAST_LEARNING_KEY);
      if (stored) {
        return JSON.parse(stored);
      }
    } catch {}
    return null;
  }, []);

  // Timer Interval with Automatic Replenishment Checking
  useEffect(() => {
    const interval = setInterval(() => {
      const currentTimestamp = Date.now();
      setNow(currentTimestamp);

      // 1. Check if replenishment cooldown is active
      if (quotaState.nextRefreshAt) {
        if (currentTimestamp >= quotaState.nextRefreshAt) {
          // COOLDOWN FINISHED! AUTOMATICALLY REPLENISH THE 15-MIN QUOTA!
          const refreshedSession: PlaySession = {
            startTime: currentTimestamp,
            elapsedSeconds: 0,
            isRunning: true,
            completedRounds: session.completedRounds,
            pointsEarned: session.pointsEarned
          };
          const refreshedQuota: QuotaState = {
            quotaFinishedAt: null,
            nextRefreshAt: null,
            cooldownSeconds: quotaState.cooldownSeconds
          };
          setSession(refreshedSession);
          setQuotaState(refreshedQuota);
          setShowSummaryModal(false);
          setShowQuotaRefreshedToast(true);
          try {
            sessionStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(refreshedSession));
            localStorage.removeItem(QUOTA_STORAGE_KEY);
          } catch {}
          return;
        }
        return; // Pauses session elapsed accumulation while in cooldown
      }

      // 2. Normal play session ticking
      if (!session.isRunning) return;

      setSession((prev) => {
        const nextElapsed = prev.elapsedSeconds + 1;
        const updated = { ...prev, elapsedSeconds: nextElapsed };
        try {
          sessionStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(updated));
        } catch {}

        // If the 15-minute quota is reached
        if (nextElapsed >= TARGET_SECONDS) {
          const finishedAt = currentTimestamp;
          const nextRefresh = finishedAt + quotaState.cooldownSeconds * 1000;
          const newQuota: QuotaState = {
            quotaFinishedAt: finishedAt,
            nextRefreshAt: nextRefresh,
            cooldownSeconds: quotaState.cooldownSeconds
          };
          setQuotaState(newQuota);
          try {
            localStorage.setItem(QUOTA_STORAGE_KEY, JSON.stringify(newQuota));
          } catch {}

          if (!showSummaryModal) {
            setShowSummaryModal(true);
          }
        }
        return updated;
      });
    }, 1000);

    return () => clearInterval(interval);
  }, [session.isRunning, quotaState, showSummaryModal, session.completedRounds, session.pointsEarned]);

  const toggleTimerRunning = () => {
    setSession((prev) => {
      const updated = { ...prev, isRunning: !prev.isRunning };
      try {
        sessionStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(updated));
      } catch {}
      return updated;
    });
  };

  const replenishQuotaNow = () => {
    const freshSession: PlaySession = {
      startTime: Date.now(),
      elapsedSeconds: 0,
      isRunning: true,
      completedRounds: session.completedRounds,
      pointsEarned: session.pointsEarned
    };
    const freshQuota: QuotaState = {
      quotaFinishedAt: null,
      nextRefreshAt: null,
      cooldownSeconds: quotaState.cooldownSeconds
    };
    setSession(freshSession);
    setQuotaState(freshQuota);
    setShowSummaryModal(false);
    setReminderDismissed(false);
    setShowQuotaRefreshedToast(true);
    setTimeout(() => setShowQuotaRefreshedToast(false), 6000);
    try {
      sessionStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(freshSession));
      localStorage.removeItem(QUOTA_STORAGE_KEY);
    } catch {}
  };

  const setCooldownDuration = (seconds: number) => {
    setQuotaState((prev) => {
      const updated = {
        ...prev,
        cooldownSeconds: seconds,
        nextRefreshAt: prev.quotaFinishedAt ? prev.quotaFinishedAt + seconds * 1000 : null
      };
      try {
        localStorage.setItem(QUOTA_STORAGE_KEY, JSON.stringify(updated));
      } catch {}
      return updated;
    });
    setIsCooldownSettingsOpen(false);
  };

  const handleInterestToggle = (interest: string) => {
    const updated = selectedInterests.includes(interest)
      ? selectedInterests.filter((i) => i !== interest)
      : [...selectedInterests, interest];

    const finalInterests = updated.length > 0 ? updated : [interest];
    setSelectedInterests(finalInterests);
    try {
      localStorage.setItem(INTERESTS_STORAGE_KEY, JSON.stringify(finalInterests));
    } catch {}
  };

  const recordRoundCompleted = (points: number) => {
    setSession((prev) => {
      const updated = {
        ...prev,
        completedRounds: prev.completedRounds + 1,
        pointsEarned: prev.pointsEarned + points
      };
      try {
        sessionStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(updated));
        const allTime = JSON.parse(localStorage.getItem(STATS_STORAGE_KEY) || '{"rounds":0,"points":0}');
        allTime.rounds = (allTime.rounds || 0) + 1;
        allTime.points = (allTime.points || 0) + points;
        localStorage.setItem(STATS_STORAGE_KEY, JSON.stringify(allTime));
      } catch {}
      return updated;
    });
  };

  const handleReturnToLearning = () => {
    if (previousLearningLocation && previousLearningLocation.courseId) {
      navigate(`/course/${previousLearningLocation.courseId}`);
    } else {
      navigate('/dashboard');
    }
  };

  const isQuotaDepleted = !!quotaState.nextRefreshAt && now < quotaState.nextRefreshAt;
  const cooldownRemainingSeconds = isQuotaDepleted
    ? Math.max(0, Math.floor((quotaState.nextRefreshAt! - now) / 1000))
    : 0;
  const cooldownMinutes = Math.floor(cooldownRemainingSeconds / 60);
  const cooldownSecs = cooldownRemainingSeconds % 60;
  const cooldownProgressPercent = isQuotaDepleted
    ? Math.min(100, Math.round(((quotaState.cooldownSeconds - cooldownRemainingSeconds) / quotaState.cooldownSeconds) * 100))
    : 100;

  const remainingSeconds = Math.max(0, TARGET_SECONDS - session.elapsedSeconds);
  const remainingMinutes = Math.floor(remainingSeconds / 60);
  const remainingSecs = remainingSeconds % 60;
  const elapsedMinutes = Math.floor(session.elapsedSeconds / 60);
  const elapsedSecs = session.elapsedSeconds % 60;
  const progressPercent = Math.min(100, Math.round((session.elapsedSeconds / TARGET_SECONDS) * 100));

  const showGentleReminder = !isQuotaDepleted && remainingSeconds <= 120 && remainingSeconds > 0 && !reminderDismissed;

  return (
    <div className="space-y-6 pb-12 animate-fade-in text-[#1D2421] dark:text-[#F4EBDD] font-sans">
      {/* Replenished Toast Notification Banner */}
      {showQuotaRefreshedToast && (
        <div className="p-4 rounded-2xl bg-emerald-50/90 dark:bg-[#1C1F1D] border border-emerald-200 dark:border-emerald-500/40 text-emerald-800 dark:text-emerald-200 text-xs flex items-center justify-between shadow-sm animate-fade-in">
          <div className="flex items-center space-x-3">
            <div className="w-8 h-8 rounded-lg bg-emerald-500/15 flex items-center justify-center shrink-0">
              <Sparkles className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
            </div>
            <div>
              <strong className="text-[#1D2421] dark:text-[#F4EBDD] text-sm">🎉 15-Minute PlayZone Quota Refreshed!</strong>
              <p className="text-[11px] text-emerald-700 dark:text-emerald-300 mt-0.5">
                Your brain recharge quota has replenished. You have a fresh 15:00 minutes available.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setShowQuotaRefreshedToast(false)}
            className="text-xs text-emerald-700 dark:text-emerald-400 hover:text-emerald-900 dark:hover:text-white uppercase font-mono font-bold px-3 py-1.5 bg-white dark:bg-[#242825] rounded-lg border border-emerald-200 dark:border-emerald-500/30 transition-colors"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Header & 15-Minute Session HUD */}
      <div className={`border rounded-2xl p-5 sm:p-6 shadow-sm relative overflow-hidden transition-all duration-300 ${
        isQuotaDepleted
          ? 'bg-amber-50/70 dark:bg-[#1C1F1D] border-amber-200 dark:border-amber-500/40'
          : 'bg-white dark:bg-[#1C1F1D] border-[#E2D5C1] dark:border-[#2C312E]'
      }`}>
        <div className={`absolute top-0 right-0 w-80 h-40 rounded-full blur-3xl pointer-events-none ${
          isQuotaDepleted ? 'bg-amber-500/10' : 'bg-[#E76F45]/10'
        }`} />

        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-5 relative z-10">
          <div>
            <div className="flex items-center space-x-2 text-xs font-mono font-bold uppercase tracking-wider mb-1">
              {isQuotaDepleted ? (
                <span className="text-amber-600 dark:text-amber-400 flex items-center space-x-1.5">
                  <Hourglass className="w-4 h-4 text-amber-600 dark:text-amber-400 animate-pulse" />
                  <span>Quota Depleted • Cooldown Replenishment Active</span>
                </span>
              ) : (
                <span className="text-[#E76F45] dark:text-[#E6A65D] flex items-center space-x-1.5">
                  <Gamepad2 className="w-4 h-4 text-[#E76F45] dark:text-[#E6A65D]" />
                  <span>Student Play Zone • Non-Graded Brain Recharge</span>
                </span>
              )}
            </div>
            <h1 className="text-2xl sm:text-3xl font-extrabold text-[#1D2421] dark:text-[#F4EBDD] tracking-tight flex flex-wrap items-center gap-2.5">
              <span>Play Zone & Mind Recharge</span>
              {isQuotaDepleted ? (
                <span className="px-2.5 py-0.5 rounded-full bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30 text-xs font-mono font-semibold flex items-center space-x-1">
                  <Clock className="w-3 h-3 text-amber-600 dark:text-amber-400" />
                  <span>Recharging Quota</span>
                </span>
              ) : (
                <span className="px-2.5 py-0.5 rounded-full bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20 text-xs font-mono font-semibold flex items-center space-x-1">
                  <Sparkles className="w-3 h-3 text-emerald-600 dark:text-emerald-400" />
                  <span>AI Dynamic Active</span>
                </span>
              )}
            </h1>
            <p className="text-xs sm:text-sm text-[#5C6660] dark:text-[#A39B8E] mt-1 max-w-2xl leading-relaxed">
              {isQuotaDepleted
                ? `You've utilized your 15-minute cognitive break. Return to your course while your quota automatically replenishes, or grant an early break.`
                : `Take an invigorating 15-minute cognitive break. Enjoy multi-themed memory cards, infinite AI-generated trivia, and non-repetitive challenges.`
              }
            </p>
          </div>

          {/* 15-Minute Target / Replenishment Cooldown Timer HUD */}
          <div className={`border rounded-xl p-4 flex flex-col sm:flex-row items-center gap-4 shrink-0 ${
            isQuotaDepleted ? 'bg-white dark:bg-[#242825] border-amber-200 dark:border-amber-500/30' : 'bg-[#EFE3D0] dark:bg-[#242825] border-[#E2D5C1] dark:border-[#2C312E]'
          }`}>
            <div className="text-center sm:text-left">
              {isQuotaDepleted ? (
                <>
                  <div className="flex items-center justify-center sm:justify-start space-x-1.5 text-[11px] font-mono text-amber-600 dark:text-amber-400 uppercase font-bold">
                    <Hourglass className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
                    <span>REFRESH COOLDOWN</span>
                  </div>
                  <div className="text-2xl font-mono font-extrabold text-amber-600 dark:text-amber-300 mt-0.5 tracking-wider">
                    {String(cooldownMinutes).padStart(2, '0')}:{String(cooldownSecs).padStart(2, '0')}
                    <span className="text-[10px] text-amber-600/80 dark:text-amber-400/80 ml-1.5 font-normal">UNTIL 15M REPLENISHES</span>
                  </div>
                  <div className="text-[10px] font-mono text-[#5C6660] dark:text-[#A39B8E]">
                    Auto-replenishing 15m quota ({cooldownProgressPercent}% complete)
                  </div>
                </>
              ) : (
                <>
                  <div className="flex items-center justify-center sm:justify-start space-x-1.5 text-[11px] font-mono text-[#5C6660] dark:text-[#A39B8E] uppercase font-bold">
                    <Clock className="w-3.5 h-3.5 text-[#E76F45] dark:text-[#E6A65D]" />
                    <span>15-MIN TARGET</span>
                  </div>
                  <div className="text-2xl font-mono font-extrabold text-[#1D2421] dark:text-[#F4EBDD] mt-0.5 tracking-wider">
                    {String(remainingMinutes).padStart(2, '0')}:{String(remainingSecs).padStart(2, '0')}
                    <span className="text-[10px] text-[#5C6660] dark:text-[#A39B8E] ml-1.5 font-normal">REMAINING</span>
                  </div>
                  <div className="text-[10px] font-mono text-[#5C6660] dark:text-[#A39B8E]">
                    Elapsed: {String(elapsedMinutes).padStart(2, '0')}:{String(elapsedSecs).padStart(2, '0')} • {session.completedRounds} rounds
                  </div>
                </>
              )}
            </div>

            {/* Timer Controls & Replenishment Actions */}
            <div className="flex items-center gap-2">
              {isQuotaDepleted ? (
                <>
                  <button
                    type="button"
                    onClick={replenishQuotaNow}
                    className="px-3.5 py-2 rounded-xl bg-amber-500 hover:bg-amber-600 text-[#1D2421] font-mono text-xs font-bold flex items-center space-x-1.5 shadow-sm transition-all"
                    title="Instantly replenish quota (Study Break Granted / Test Mode)"
                  >
                    <Zap className="w-3.5 h-3.5 fill-current" />
                    <span>Replenish Now</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleReturnToLearning}
                    className="px-3.5 py-2 rounded-xl bg-white dark:bg-[#1C1F1D] hover:bg-[#EFE3D0] border border-[#E2D5C1] dark:border-[#2C312E] text-[#1D2421] dark:text-[#F4EBDD] font-mono text-xs font-bold flex items-center space-x-1.5 transition-all"
                  >
                    <span>Return to Study</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={toggleTimerRunning}
                    className="p-2.5 rounded-lg bg-white dark:bg-[#1C1F1D] hover:bg-[#EFE3D0] dark:hover:bg-[#242825]0/20 text-[#5C6660] dark:text-[#F4EBDD]/85 hover:text-[#1D2421] dark:hover:text-white border border-[#E2D5C1] dark:border-[#2C312E] transition-colors"
                    title={session.isRunning ? 'Pause Timer' : 'Resume Timer'}
                  >
                    {session.isRunning ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4 text-emerald-500 dark:text-emerald-400" />}
                  </button>
                  <button
                    type="button"
                    onClick={replenishQuotaNow}
                    className="p-2.5 rounded-lg bg-white dark:bg-[#1C1F1D] hover:bg-[#EFE3D0] dark:hover:bg-[#242825]0/20 text-[#5C6660] dark:text-[#F4EBDD]/85 hover:text-[#1D2421] dark:hover:text-white border border-[#E2D5C1] dark:border-[#2C312E] transition-colors"
                    title="Reset 15-Min Timer"
                  >
                    <RotateCcw className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={handleReturnToLearning}
                    className="px-3.5 py-2 rounded-xl bg-[#253B35] hover:bg-[#1D2F2A] dark:bg-[#E76F45] dark:hover:bg-[#D45E34] text-white font-mono text-xs font-bold flex items-center space-x-1.5 shadow-sm transition-all"
                  >
                    <span>Return to Study</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </>
              )}

              {/* Cooldown Settings Popover Toggle */}
              <div className="relative">
                <button
                  type="button"
                  onClick={() => setIsCooldownSettingsOpen((prev) => !prev)}
                  className="p-2 rounded-lg bg-white dark:bg-[#1C1F1D] hover:bg-[#EFE3D0] dark:hover:bg-[#242825]0/20 text-[#5C6660] dark:text-[#F4EBDD]/85 hover:text-[#1D2421] dark:hover:text-white border border-[#E2D5C1] dark:border-[#2C312E] text-[10px] font-mono"
                  title="Configure Replenishment Cooldown Duration"
                >
                  ⚙️ {Math.round(quotaState.cooldownSeconds / 60)}m
                </button>

                {isCooldownSettingsOpen && (
                  <div className="absolute right-0 top-full mt-2 w-52 p-3 rounded-xl bg-white dark:bg-[#1C1F1D] border border-[#E2D5C1] dark:border-[#2C312E] shadow-xl z-50 text-xs font-mono space-y-2 animate-fade-in">
                    <span className="text-[10px] text-[#5C6660] dark:text-[#A39B8E] uppercase font-bold block">
                      Replenish Cooldown Time
                    </span>
                    <div className="grid grid-cols-2 gap-1.5">
                      <button
                        type="button"
                        onClick={() => setCooldownDuration(30 * 60)}
                        className={`p-1.5 rounded text-[11px] text-center ${
                          quotaState.cooldownSeconds === 1800 ? 'bg-[#253B35] dark:bg-[#E76F45] text-white font-bold' : 'bg-[#EFE3D0] dark:bg-[#242825] text-[#5C6660] dark:text-[#F4EBDD]/85 hover:bg-[#EFE3D0]'
                        }`}
                      >
                        30 Mins (Standard)
                      </button>
                      <button
                        type="button"
                        onClick={() => setCooldownDuration(15 * 60)}
                        className={`p-1.5 rounded text-[11px] text-center ${
                          quotaState.cooldownSeconds === 900 ? 'bg-[#253B35] dark:bg-[#E76F45] text-white font-bold' : 'bg-[#EFE3D0] dark:bg-[#242825] text-[#5C6660] dark:text-[#F4EBDD]/85 hover:bg-[#EFE3D0]'
                        }`}
                      >
                        15 Mins
                      </button>
                      <button
                        type="button"
                        onClick={() => setCooldownDuration(45 * 60)}
                        className={`p-1.5 rounded text-[11px] text-center ${
                          quotaState.cooldownSeconds === 2700 ? 'bg-[#253B35] dark:bg-[#E76F45] text-white font-bold' : 'bg-[#EFE3D0] dark:bg-[#242825] text-[#5C6660] dark:text-[#F4EBDD]/85 hover:bg-[#EFE3D0]'
                        }`}
                      >
                        45 Mins
                      </button>
                      <button
                        type="button"
                        onClick={() => setCooldownDuration(60)}
                        className={`p-1.5 rounded text-[11px] text-center ${
                          quotaState.cooldownSeconds === 60 ? 'bg-amber-500 text-[#1D2421] font-bold' : 'bg-[#EFE3D0] dark:bg-[#242825] text-[#5C6660] dark:text-[#F4EBDD]/85 hover:bg-[#EFE3D0]'
                        }`}
                        title="1 minute cooldown for quick testing"
                      >
                        ⚡ 1 Min (Test)
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>

        {/* Visual Target / Replenishment Progress Bar */}
        <div className="mt-4 pt-3 border-t border-[#E2D5C1] dark:border-[#2C312E] flex items-center gap-3">
          <div className="flex-1 h-2 bg-[#EFE3D0] dark:bg-[#242825] rounded-full overflow-hidden border border-[#E2D5C1] dark:border-[#2C312E]">
            {isQuotaDepleted ? (
              <div
                className="h-full transition-all duration-500 bg-gradient-to-r from-amber-500 via-orange-400 to-emerald-400"
                style={{ width: `${cooldownProgressPercent}%` }}
              />
            ) : (
              <div
                className={`h-full transition-all duration-500 ${
                  progressPercent >= 100
                    ? 'bg-amber-400'
                    : progressPercent >= 85
                    ? 'bg-amber-400'
                    : 'bg-gradient-to-r from-[#E76F45] to-[#E6A65D]'
                }`}
                style={{ width: `${progressPercent}%` }}
              />
            )}
          </div>
          <span className="text-[11px] font-mono text-[#5C6660] dark:text-[#A39B8E] font-bold shrink-0">
            {isQuotaDepleted
              ? `${cooldownProgressPercent}% Cooldown Elapsed`
              : `${progressPercent}% of 15m`
            }
          </span>
        </div>

        {/* Gentle 2-Minute Approach Reminder */}
        {showGentleReminder && (
          <div className="mt-3 p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 flex items-center justify-between text-xs text-amber-800 dark:text-amber-200 animate-fade-in">
            <div className="flex items-center space-x-2">
              <AlertCircle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
              <span>
                <strong>Session Wrap-up:</strong> Less than 2 minutes remain in your 15-minute brain break. Finish your current round at your own pace!
              </span>
            </div>
            <button
              type="button"
              onClick={() => setReminderDismissed(true)}
              className="text-[10px] font-mono text-amber-700 dark:text-amber-400 hover:underline uppercase shrink-0 ml-3"
            >
              Dismiss
            </button>
          </div>
        )}

        {/* Previous Learning Context Banner */}
        {previousLearningLocation && (
          <div className="mt-3 pt-2 text-[11px] font-mono text-[#5C6660] dark:text-[#A39B8E] flex items-center space-x-2">
            <BookOpen className="w-3.5 h-3.5 text-[#E76F45] dark:text-[#E6A65D]" />
            <span>
              Active Course Saved: <strong className="text-[#1D2421] dark:text-[#F4EBDD]">{previousLearningLocation.courseTitle}</strong>
              {previousLearningLocation.moduleTitle ? ` • ${previousLearningLocation.moduleTitle}` : ''}
            </span>
          </div>
        )}
      </div>

      {/* Category Navigation Tabs & Personalization */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        {/* Category Tabs */}
        <div className="flex flex-wrap items-center gap-2 p-1.5 bg-white dark:bg-[#1C1F1D] border border-[#E2D5C1] dark:border-[#2C312E] rounded-2xl font-mono text-xs shadow-sm">
          <button
            type="button"
            onClick={() => setActiveCategory('brain-games')}
            className={`px-3.5 py-2 rounded-xl font-bold flex items-center space-x-2 transition-all ${
              activeCategory === 'brain-games'
                ? 'bg-[#253B35] dark:bg-[#E76F45] text-white shadow-sm'
                : 'text-[#5C6660] dark:text-[#F4EBDD]/85 hover:bg-[#EFE3D0] dark:hover:bg-[#242825]'
            }`}
          >
            <Brain className="w-4 h-4" />
            <span>1. Quick Brain Games</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveCategory('gk-arena')}
            className={`px-3.5 py-2 rounded-xl font-bold flex items-center space-x-2 transition-all ${
              activeCategory === 'gk-arena'
                ? 'bg-[#253B35] dark:bg-[#E76F45] text-white shadow-sm'
                : 'text-[#5C6660] dark:text-[#F4EBDD]/85 hover:bg-[#EFE3D0] dark:hover:bg-[#242825]'
            }`}
          >
            <Globe2 className="w-4 h-4" />
            <span>2. GK Arena</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveCategory('study-quest')}
            className={`px-3.5 py-2 rounded-xl font-bold flex items-center space-x-2 transition-all ${
              activeCategory === 'study-quest'
                ? 'bg-[#253B35] dark:bg-[#E76F45] text-white shadow-sm'
                : 'text-[#5C6660] dark:text-[#F4EBDD]/85 hover:bg-[#EFE3D0] dark:hover:bg-[#242825]'
            }`}
          >
            <BookOpen className="w-4 h-4" />
            <span>3. Study Quest</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveCategory('my-interests')}
            className={`px-3.5 py-2 rounded-xl font-bold flex items-center space-x-2 transition-all ${
              activeCategory === 'my-interests'
                ? 'bg-[#253B35] dark:bg-[#E76F45] text-white shadow-sm'
                : 'text-[#5C6660] dark:text-[#F4EBDD]/85 hover:bg-[#EFE3D0] dark:hover:bg-[#242825]'
            }`}
          >
            <Heart className="w-4 h-4" />
            <span>4. My Interests</span>
          </button>
        </div>

        {/* Interests Customizer Button */}
        <div className="flex items-center space-x-2">
          <button
            type="button"
            onClick={() => setIsEditingInterests((prev) => !prev)}
            className="px-4 py-2 rounded-full bg-[#EFE3D0] dark:bg-[#242825] border border-[#E2D5C1] dark:border-[#2C312E] text-[#E76F45] dark:text-[#E6A65D] text-xs font-mono font-extrabold flex items-center space-x-1.5 transition-all hover:bg-[#253B35] dark:bg-[#E76F45] hover:text-white hover:border-[#253B35]"
          >
            <Tag className="w-3.5 h-3.5" />
            <span>My Interests ({selectedInterests.length})</span>
          </button>
        </div>
      </div>

      {/* Interests Toggle Panel */}
      {isEditingInterests && (
        <div className="p-4 rounded-xl bg-white dark:bg-[#1C1F1D] border border-[#E2D5C1] dark:border-[#2C312E] space-y-3 animate-fade-in shadow-sm">
          <div className="flex items-center justify-between">
            <h4 className="text-xs font-mono font-bold text-[#1D2421] dark:text-[#F4EBDD] uppercase tracking-wider flex items-center space-x-1.5">
              <Sparkles className="w-3.5 h-3.5 text-[#E76F45] dark:text-[#E6A65D]" />
              <span>Select Your Favorite Topics to Personalize Play Zone</span>
            </h4>
            <span className="text-[10px] font-mono text-[#5C6660] dark:text-[#A39B8E]">Kept 100% private</span>
          </div>
          <div className="flex flex-wrap gap-2">
            {AVAILABLE_INTERESTS.map((interest) => {
              const isSelected = selectedInterests.includes(interest);
              return (
                <button
                  key={interest}
                  type="button"
                  onClick={() => handleInterestToggle(interest)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-mono font-bold transition-all ${
                    isSelected
                      ? 'bg-[#253B35] dark:bg-[#E76F45] text-white shadow-sm'
                      : 'bg-[#EFE3D0] dark:bg-[#242825] text-[#5C6660] dark:text-[#F4EBDD]/85 hover:text-[#1D2421] dark:hover:text-white border border-[#E2D5C1] dark:border-[#2C312E]'
                  }`}
                >
                  {isSelected ? `✓ ${interest}` : `+ ${interest}`}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Category 1: Multi-Themed Quick Brain Games */}
      {activeCategory === 'brain-games' && (
        <BrainGamesSection onRoundComplete={recordRoundCompleted} />
      )}

      {/* Category 2: Dynamic GK Arena */}
      {activeCategory === 'gk-arena' && (
        <DynamicTriviaArenaSection
          category="gk-arena"
          title="GK Arena • General Knowledge Trivia"
          subtitle="Explore questions spanning Geography, Science, Space, History, Inventions, and Arts."
          initialQuestions={INITIAL_GK_QUESTIONS}
          badge="GK ARENA"
          onRoundComplete={recordRoundCompleted}
        />
      )}

      {/* Category 3: Dynamic Study Quest */}
      {activeCategory === 'study-quest' && (
        <DynamicTriviaArenaSection
          category="study-quest"
          title="Study Quest • Algorithmic & Computer Science Riddles"
          subtitle="Optional, stress-free practice on core CS and algorithm fundamentals. Completely non-graded."
          initialQuestions={INITIAL_STUDY_QUEST_QUESTIONS}
          badge="STUDY QUEST (NON-GRADED)"
          isStudyQuest={true}
          onRoundComplete={recordRoundCompleted}
        />
      )}

      {/* Category 4: Dynamic My Interests */}
      {activeCategory === 'my-interests' && (
        <DynamicPersonalizedInterestsSection
          selectedInterests={selectedInterests}
          onRoundComplete={recordRoundCompleted}
          onOpenInterests={() => setIsEditingInterests(true)}
        />
      )}

      {/* 15-Minute Target Completion Summary Modal */}
      {showSummaryModal && (
        <div className="fixed inset-0 z-50 bg-[#121413]/75 backdrop-blur-md flex items-center justify-center p-4 animate-fade-in">
          <div className="bg-white dark:bg-[#1C1F1D] border border-[#E2D5C1] dark:border-[#2C312E] rounded-2xl max-w-md w-full p-6 space-y-5 text-center shadow-2xl relative overflow-hidden animate-modal-enter">
            <div className="w-14 h-14 rounded-2xl bg-amber-500 text-[#1D2421] flex items-center justify-center mx-auto shadow-sm">
              <Hourglass className="w-8 h-8" />
            </div>

            <div className="space-y-1">
              <span className="text-[11px] font-mono font-bold text-amber-600 dark:text-amber-400 uppercase tracking-wider flex items-center justify-center space-x-1.5">
                <Clock className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
                <span>15-Minute Quota Completed</span>
              </span>
              <h3 className="text-xl font-bold text-[#1D2421] dark:text-[#F4EBDD]">Mind Recharged! Time for Focus</h3>
              <p className="text-xs text-[#5C6660] dark:text-[#A39B8E] leading-relaxed max-w-sm mx-auto">
                You've enjoyed your full 15-minute cognitive break. Your next fresh 15-minute PlayZone quota will automatically replenish in:
              </p>

              <div className="p-3 my-2 rounded-xl bg-amber-500/10 border border-amber-500/30 text-center">
                <div className="text-2xl font-mono font-extrabold text-amber-600 dark:text-amber-300 tracking-wider">
                  {String(cooldownMinutes).padStart(2, '0')}:{String(cooldownSecs).padStart(2, '0')}
                </div>
                <div className="text-[10px] font-mono text-amber-600/80 dark:text-amber-400/80 uppercase mt-0.5">
                  Until Fresh 15-Min Break Replenishes
                </div>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3 font-mono text-left">
              <div className="p-3 rounded-xl bg-[#EFE3D0] dark:bg-[#242825] border border-[#E2D5C1] dark:border-[#2C312E]">
                <span className="text-[10px] text-[#5C6660] dark:text-[#A39B8E] uppercase">ROUNDS PLAYED</span>
                <div className="text-xl font-extrabold text-[#1D2421] dark:text-[#F4EBDD] mt-0.5">{session.completedRounds}</div>
              </div>
              <div className="p-3 rounded-xl bg-[#EFE3D0] dark:bg-[#242825] border border-[#E2D5C1] dark:border-[#2C312E]">
                <span className="text-[10px] text-[#5C6660] dark:text-[#A39B8E] uppercase">PLAY POINTS</span>
                <div className="text-xl font-extrabold text-[#E76F45] dark:text-[#E6A65D] mt-0.5">+{session.pointsEarned} PTS</div>
              </div>
            </div>

            <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-[11px] text-emerald-700 dark:text-emerald-300 flex items-center space-x-2 text-left">
              <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
              <span>Returning to your course allows optimal memory consolidation while your quota recharges.</span>
            </div>

            <div className="space-y-2 pt-2">
              <button
                type="button"
                onClick={handleReturnToLearning}
                className="w-full py-3 rounded-xl bg-[#253B35] hover:bg-[#1D2F2A] dark:bg-[#E76F45] dark:hover:bg-[#D45E34] text-white font-mono text-xs font-bold flex items-center justify-center space-x-2 shadow-sm transition-all"
              >
                <span>RETURN TO ACTIVE COURSE</span>
                <ArrowRight className="w-4 h-4" />
              </button>

              <button
                type="button"
                onClick={replenishQuotaNow}
                className="w-full py-2.5 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/30 text-amber-700 dark:text-amber-300 text-xs font-mono font-semibold flex items-center justify-center space-x-1.5 transition-colors"
              >
                <Zap className="w-3.5 h-3.5 fill-current" />
                <span>Replenish Quota Now (Test / Study Break Done)</span>
              </button>

              <button
                type="button"
                onClick={() => setShowSummaryModal(false)}
                className="w-full py-2 rounded-xl text-[#5C6660] hover:text-[#1D2421] dark:text-[#A39B8E] dark:hover:text-[#F4EBDD] text-xs font-mono transition-colors"
              >
                Close & Browse PlayZone
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

// ==========================================
// Sub-Component 1: Multi-Themed Brain Games (Memory Cards)
// ==========================================

const BrainGamesSection: React.FC<{ onRoundComplete: (pts: number) => void }> = ({ onRoundComplete }) => {
  interface CardItem {
    id: number;
    pairKey: string;
    symbol: string;
    label: string;
    isFlipped: boolean;
    isMatched: boolean;
  }

  const [currentThemeIdx, setCurrentThemeIdx] = useState(0);
  const currentTheme = MEMORY_THEMES[currentThemeIdx];

  const generateDeck = (theme: MemoryTheme): CardItem[] => {
    // Pick 6 random icons from the 8 available in the theme
    const shuffledIcons = [...theme.icons].sort(() => Math.random() - 0.5).slice(0, 6);
    const deck: CardItem[] = [];

    shuffledIcons.forEach((item, idx) => {
      deck.push({
        id: idx * 2,
        pairKey: item.id,
        symbol: item.symbol,
        label: item.label,
        isFlipped: false,
        isMatched: false
      });
      deck.push({
        id: idx * 2 + 1,
        pairKey: item.id,
        symbol: item.symbol,
        label: item.label,
        isFlipped: false,
        isMatched: false
      });
    });

    return deck.sort(() => Math.random() - 0.5);
  };

  const [cards, setCards] = useState<CardItem[]>(() => generateDeck(MEMORY_THEMES[0]));
  const [flippedCards, setFlippedCards] = useState<number[]>([]);
  const [moves, setMoves] = useState(0);
  const [matchesFound, setMatchesFound] = useState(0);
  const [isProcessing, setIsProcessing] = useState(false);
  const [gameWon, setGameWon] = useState(false);

  const resetGame = (nextThemeIdx?: number) => {
    const themeIndex = nextThemeIdx !== undefined ? nextThemeIdx : (currentThemeIdx + 1) % MEMORY_THEMES.length;
    setCurrentThemeIdx(themeIndex);
    setCards(generateDeck(MEMORY_THEMES[themeIndex]));
    setFlippedCards([]);
    setMoves(0);
    setMatchesFound(0);
    setIsProcessing(false);
    setGameWon(false);
  };

  const handleCardClick = (id: number) => {
    if (isProcessing) return;
    const clicked = cards.find((c) => c.id === id);
    if (!clicked || clicked.isFlipped || clicked.isMatched) return;

    if (flippedCards.length === 0) {
      setCards((prev) =>
        prev.map((c) => (c.id === id ? { ...c, isFlipped: true } : c))
      );
      setFlippedCards([id]);
    } else if (flippedCards.length === 1) {
      const firstId = flippedCards[0];
      const firstCard = cards.find((c) => c.id === firstId);
      if (!firstCard) return;

      setCards((prev) =>
        prev.map((c) => (c.id === id ? { ...c, isFlipped: true } : c))
      );
      setFlippedCards([firstId, id]);
      setMoves((m) => m + 1);
      setIsProcessing(true);

      if (firstCard.pairKey === clicked.pairKey) {
        setTimeout(() => {
          setCards((prev) =>
            prev.map((c) =>
              c.id === firstId || c.id === id ? { ...c, isMatched: true } : c
            )
          );
          setFlippedCards([]);
          setIsProcessing(false);
          const newMatches = matchesFound + 1;
          setMatchesFound(newMatches);

          if (newMatches === 6) {
            setGameWon(true);
            onRoundComplete(50);
          }
        }, 400);
      } else {
        setTimeout(() => {
          setCards((prev) =>
            prev.map((c) =>
              c.id === firstId || c.id === id ? { ...c, isFlipped: false } : c
            )
          );
          setFlippedCards([]);
          setIsProcessing(false);
        }, 900);
      }
    }
  };

  return (
    <div className="bg-white dark:bg-[#1C1F1D] border border-[#E2D5C1] dark:border-[#2C312E] rounded-2xl p-6 space-y-5 shadow-sm">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[#E2D5C1] dark:border-[#2C312E] pb-4">
        <div>
          <div className="flex items-center space-x-2">
            <span className="px-2 py-0.5 rounded-full bg-[#EFE3D0] dark:bg-[#242825] text-[#E76F45] dark:text-[#E6A65D] border border-[#E2D5C1] dark:border-[#2C312E] text-[10px] font-mono font-bold">
              MEMORY FLIP PAIRS
            </span>
            <span className="px-2 py-0.5 rounded-full bg-[#EFE3D0] dark:bg-[#242825] text-[#E76F45] dark:text-[#E6A65D] border border-[#E2D5C1] dark:border-[#2C312E] text-[10px] font-mono font-bold">
              {currentTheme.badge}
            </span>
          </div>
          <h2 className="text-lg font-bold text-[#1D2421] dark:text-[#F4EBDD] mt-1">
            Deck: {currentTheme.name}
          </h2>
          <p className="text-xs text-[#5C6660] dark:text-[#A39B8E]">
            Flip and match 6 identical concept pairs. Each round randomly loads fresh themes and symbols!
          </p>
        </div>

        <div className="flex items-center space-x-3 font-mono text-xs">
          <div className="bg-[#EFE3D0] dark:bg-[#242825] px-3 py-1.5 rounded-lg border border-[#E2D5C1] dark:border-[#2C312E]">
            <span className="text-[#5C6660] dark:text-[#A39B8E]">Moves: </span>
            <span className="font-bold text-[#1D2421] dark:text-[#F4EBDD]">{moves}</span>
          </div>
          <div className="bg-[#EFE3D0] dark:bg-[#242825] px-3 py-1.5 rounded-lg border border-[#E2D5C1] dark:border-[#2C312E]">
            <span className="text-[#5C6660] dark:text-[#A39B8E]">Pairs: </span>
            <span className="font-bold text-emerald-600 dark:text-emerald-400">{matchesFound} / 6</span>
          </div>
          <button
            type="button"
            onClick={() => resetGame()}
            className="p-2 rounded-lg bg-[#EFE3D0] dark:bg-[#242825] hover:bg-[#EFE3D0] dark:hover:bg-[#242825]0/20 text-[#5C6660] dark:text-[#F4EBDD]/85 hover:text-[#1D2421] dark:hover:text-white border border-[#E2D5C1] dark:border-[#2C312E] transition-colors flex items-center space-x-1"
            title="Next Deck Theme"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span className="hidden sm:inline text-[10px]">Switch Theme</span>
          </button>
        </div>
      </div>

      {/* Card Grid */}
      <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-6 gap-3 sm:gap-4">
        {cards.map((card) => {
          const isOpen = card.isFlipped || card.isMatched;
          return (
            <button
              key={card.id}
              type="button"
              onClick={() => handleCardClick(card.id)}
              disabled={isOpen}
              className={`h-28 rounded-xl border flex flex-col items-center justify-center p-2 text-center transition-all duration-300 select-none ${
                card.isMatched
                  ? 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-400 dark:border-emerald-500/50 text-emerald-700 dark:text-emerald-300'
                  : isOpen
                  ? 'bg-[#EFE3D0] dark:bg-[#242825] border-[#E76F45] text-[#1D2421] dark:text-[#F4EBDD]'
                  : 'bg-[#EFE3D0] dark:bg-[#242825] border-[#E2D5C1] dark:border-[#2C312E] hover:border-[#E76F45]/60 hover:bg-[#EFE3D0] dark:hover:bg-[#242825]0/15 cursor-pointer'
              }`}
            >
              {isOpen ? (
                <>
                  <span className="text-2xl sm:text-3xl mb-1">{card.symbol}</span>
                  <span className="text-[10px] font-mono font-bold leading-tight">{card.label}</span>
                </>
              ) : (
                <div className="w-8 h-8 rounded-lg bg-white dark:bg-[#1C1F1D] border border-[#E2D5C1] dark:border-[#2C312E] flex items-center justify-center font-mono text-xs font-bold text-[#E76F45] dark:text-[#E6A65D]">
                  ?
                </div>
              )}
            </button>
          );
        })}
      </div>

      {/* Victory Banner */}
      {gameWon && (
        <div className="p-4 rounded-xl bg-emerald-50 dark:bg-[#242825] border border-emerald-200 dark:border-emerald-500/30 flex flex-col sm:flex-row items-center justify-between gap-3 animate-fade-in">
          <div className="flex items-center space-x-3 text-emerald-800 dark:text-emerald-300 text-xs">
            <CheckCircle2 className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0" />
            <div>
              <strong>Superb memory recall!</strong> Cleared {currentTheme.name} in {moves} moves. +50 Play Points awarded!
            </div>
          </div>
          <button
            type="button"
            onClick={() => resetGame()}
            className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-mono font-bold transition-all shadow-sm flex items-center space-x-1.5"
          >
            <span>Play Next Theme</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
    </div>
  );
};

// ==========================================
// Sub-Component 2 & 3: Dynamic Trivia Arena (GK Arena & Study Quest)
// ==========================================

interface DynamicTriviaArenaProps {
  category: 'gk-arena' | 'study-quest';
  title: string;
  subtitle: string;
  initialQuestions: PlayZoneQuestion[];
  badge: string;
  isStudyQuest?: boolean;
  onRoundComplete: (pts: number) => void;
}

const DynamicTriviaArenaSection: React.FC<DynamicTriviaArenaProps> = ({
  category,
  title,
  subtitle,
  initialQuestions,
  badge,
  isStudyQuest = false,
  onRoundComplete
}) => {
  // Persistent tracking of seen/answered question IDs across sessions
  const [seenIds, setSeenIds] = useState<Set<string>>(() => {
    try {
      const stored = localStorage.getItem(`${ANSWERED_QUESTIONS_KEY}_${category}`);
      if (stored) {
        const arr = JSON.parse(stored);
        if (Array.isArray(arr)) return new Set(arr);
      }
    } catch {}
    return new Set();
  });

  // Pool of available questions (randomly shuffled initial pool as fallback)
  const [questionsPool, setQuestionsPool] = useState<PlayZoneQuestion[]>(() => {
    return [...initialQuestions].sort(() => Math.random() - 0.5);
  });

  const [currentIdx, setCurrentIdx] = useState(0);
  const [selectedOption, setSelectedOption] = useState<number | null>(null);
  const [isSubmitted, setIsSubmitted] = useState(false);
  const [showHint, setShowHint] = useState(false);
  const [score, setScore] = useState(0);
  const [isGeneratingAi, setIsGeneratingAi] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);

  // Function to fetch fresh AI questions from backend Gemini model
  const fetchFreshQuestions = useCallback(async (putAtFront = false) => {
    setIsGeneratingAi(true);
    setAiError(null);
    try {
      const excludeList = Array.from(seenIds);
      const res = await playZoneApi.generate({
        category,
        exclude_questions: excludeList,
        num_questions: 3
      });
      if (res && Array.isArray(res.questions) && res.questions.length > 0) {
        const tagged: PlayZoneQuestion[] = res.questions.map((n: PlayZoneQuestion) => ({
          ...n,
          isAiGenerated: true
        }));

        setQuestionsPool((prev) => {
          const existingIds = new Set(prev.map((p) => p.id));
          const newOnes = tagged.filter((n) => !existingIds.has(n.id));
          if (putAtFront && newOnes.length > 0) {
            return [...newOnes, ...prev];
          }
          return [...prev, ...newOnes];
        });

        if (putAtFront) {
          setCurrentIdx(0);
          setSelectedOption(null);
          setIsSubmitted(false);
          setShowHint(false);
        }
      }
    } catch (e) {
      console.warn('PlayZone AI trivia fetch notice:', e);
      setAiError('AI question generator is temporarily unavailable. Playing with local starter deck.');
    } finally {
      setIsGeneratingAi(false);
    }
  }, [category, seenIds]);

  // Fetch brand new AI questions on initial mount so user immediately gets fresh content
  useEffect(() => {
    fetchFreshQuestions(true);
  }, [category]);

  const q = questionsPool[currentIdx] || initialQuestions[0];

  const handleSelectOption = (idx: number) => {
    if (isSubmitted) return;
    setSelectedOption(idx);
    setIsSubmitted(true);

    // Persist seen question ID so it is NEVER repeated across reloads
    setSeenIds((prev) => {
      const next = new Set(prev).add(q.id).add(q.question);
      try {
        localStorage.setItem(`${ANSWERED_QUESTIONS_KEY}_${category}`, JSON.stringify(Array.from(next)));
      } catch {}
      return next;
    });

    const isCorrect = idx === q.correct;
    if (isCorrect) {
      setScore((s) => s + 1);
      onRoundComplete(25);
    } else {
      onRoundComplete(5); // Effort points
    }
  };

  const handleNextQuestion = () => {
    setSelectedOption(null);
    setIsSubmitted(false);
    setShowHint(false);

    // Pick from unseen questions randomly
    const unseen = questionsPool
      .map((item, idx) => ({ item, idx }))
      .filter(({ item }) => !seenIds.has(item.id) && !seenIds.has(item.question));

    if (unseen.length > 0) {
      const randomPick = unseen[Math.floor(Math.random() * unseen.length)];
      setCurrentIdx(randomPick.idx);
      // If pool is running low on unseen questions, pre-fetch in background
      if (unseen.length <= 2) {
        fetchFreshQuestions(false);
      }
    } else {
      // All questions seen: fetch fresh AI questions immediately and display
      fetchFreshQuestions(true);
    }
  };

  const isCorrect = selectedOption !== null && selectedOption === q.correct;

  return (
    <div className="bg-white dark:bg-[#1C1F1D] border border-[#E2D5C1] dark:border-[#2C312E] rounded-2xl p-6 space-y-5 shadow-sm">
      {/* Top Banner */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[#E2D5C1] dark:border-[#2C312E] pb-4">
        <div>
          <div className="flex items-center space-x-2">
            <span className="px-2 py-0.5 rounded-full bg-[#EFE3D0] dark:bg-[#242825] text-[#E76F45] dark:text-[#E6A65D] border border-[#E2D5C1] dark:border-[#2C312E] text-[10px] font-mono font-bold">
              {badge}
            </span>
            {isStudyQuest && (
              <span className="text-[10px] font-mono text-emerald-600 dark:text-emerald-400">
                Non-graded practice
              </span>
            )}
            {q.isAiGenerated && (
              <span className="px-2 py-0.5 rounded-full bg-[#EFE3D0] dark:bg-[#242825] text-[#E76F45] dark:text-[#E6A65D] border border-[#E2D5C1] dark:border-[#2C312E] text-[10px] font-mono font-bold flex items-center space-x-1">
                <Sparkles className="w-2.5 h-2.5 text-[#E76F45] dark:text-[#E6A65D]" />
                <span>AI Generated (Fresh)</span>
              </span>
            )}
          </div>
          <h2 className="text-lg font-bold text-[#1D2421] dark:text-[#F4EBDD] mt-1">{title}</h2>
          <p className="text-xs text-[#5C6660] dark:text-[#A39B8E]">{subtitle}</p>
        </div>

        <div className="font-mono text-xs flex items-center space-x-2">
          <button
            type="button"
            onClick={() => fetchFreshQuestions(true)}
            disabled={isGeneratingAi}
            className="px-2.5 py-1.5 rounded-lg bg-[#EFE3D0] dark:bg-[#242825] hover:bg-[#E2D5C1]/80 dark:hover:bg-[#242825]0/20 border border-[#E2D5C1] dark:border-[#2C312E] text-[#E76F45] dark:text-[#E6A65D] text-[11px] font-bold flex items-center space-x-1 transition-all disabled:opacity-50"
            title="Generate a brand new AI question"
          >
            {isGeneratingAi ? (
              <>
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                <span>Generating AI Trivia...</span>
              </>
            ) : (
              <>
                <Sparkles className="w-3.5 h-3.5" />
                <span>✨ New AI Question</span>
              </>
            )}
          </button>
          <div className="bg-[#EFE3D0] dark:bg-[#242825] px-3 py-1.5 rounded-lg border border-[#E2D5C1] dark:border-[#2C312E]">
            <span className="text-[#5C6660] dark:text-[#A39B8E]">Score: </span>
            <span className="font-bold text-emerald-600 dark:text-emerald-400">{score}</span>
          </div>
        </div>
      </div>

      {aiError && (
        <StatePanel
          variant="unavailable"
          title="AI Trivia Generator Unavailable"
          message={aiError}
          actionLabel="Retry AI"
          onAction={() => fetchFreshQuestions(true)}
        />
      )}

      {/* Question Card */}
      <div className="p-4 sm:p-5 rounded-xl bg-[#EFE3D0] dark:bg-[#242825] border border-[#E2D5C1] dark:border-[#2C312E] space-y-2">
        <div className="flex items-center justify-between text-[11px] font-mono text-[#5C6660] dark:text-[#A39B8E]">
          <span>TOPIC: {q.category || q.topic || 'General'}</span>
          {q.hint && (
            <button
              type="button"
              onClick={() => setShowHint((h) => !h)}
              className="text-[#E76F45] dark:text-[#E6A65D] hover:underline flex items-center space-x-1"
            >
              <Lightbulb className="w-3.5 h-3.5" />
              <span>{showHint ? 'Hide Hint' : 'Show Hint'}</span>
            </button>
          )}
        </div>
        <h3 className="text-base sm:text-lg font-semibold text-[#1D2421] dark:text-[#F4EBDD] leading-relaxed">
          {q.question}
        </h3>

        {showHint && q.hint && (
          <div className="p-3 rounded-lg bg-white dark:bg-[#1C1F1D] border border-[#E2D5C1] dark:border-[#2C312E] text-xs text-[#1D2421] dark:text-[#F4EBDD] animate-fade-in flex items-start space-x-2">
            <Lightbulb className="w-4 h-4 text-[#E76F45] dark:text-[#E6A65D] shrink-0 mt-0.5" />
            <p><strong>Hint:</strong> {q.hint}</p>
          </div>
        )}
      </div>

      {/* Options List */}
      <div className="space-y-2.5">
        {q.options.map((option: string, idx: number) => {
          const isSelected = selectedOption === idx;
          const isOptionCorrect = idx === q.correct;

          let btnStyles = 'bg-[#EFE3D0] dark:bg-[#242825] border-[#E2D5C1] dark:border-[#2C312E] text-[#1D2421] dark:text-[#F4EBDD] hover:bg-[#EFE3D0] dark:hover:bg-[#242825]0/15 hover:border-[#E76F45]/60';
          if (isSubmitted) {
            if (isOptionCorrect) {
              btnStyles = 'bg-emerald-50 dark:bg-emerald-500/20 border-emerald-400 dark:border-emerald-500/50 text-emerald-800 dark:text-emerald-200';
            } else if (isSelected) {
              btnStyles = 'bg-rose-50 dark:bg-rose-500/20 border-rose-400 dark:border-rose-500/50 text-rose-800 dark:text-rose-200';
            } else {
              btnStyles = 'bg-[#EFE3D0]/50 dark:bg-[#242825]/40 border-[#E2D5C1]/50 dark:border-[#2C312E] text-[#5C6660] opacity-60';
            }
          }

          return (
            <button
              key={idx}
              type="button"
              disabled={isSubmitted}
              onClick={() => handleSelectOption(idx)}
              className={`w-full p-3.5 rounded-xl border text-left text-xs sm:text-sm font-medium transition-all duration-200 flex items-center justify-between ${btnStyles}`}
            >
              <div className="flex items-center space-x-3">
                <span className="w-6 h-6 rounded-lg bg-white dark:bg-[#1C1F1D] border border-[#E2D5C1] dark:border-[#2C312E] flex items-center justify-center font-mono text-xs font-bold text-[#5C6660] dark:text-[#A39B8E] shrink-0">
                  {String.fromCharCode(65 + idx)}
                </span>
                <span>{option}</span>
              </div>

              {isSubmitted && (
                <div className="shrink-0 ml-2">
                  {isOptionCorrect ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                  ) : isSelected ? (
                    <XCircle className="w-4 h-4 text-rose-600 dark:text-rose-400" />
                  ) : null}
                </div>
              )}
            </button>
          );
        })}
      </div>

      {/* Post Answer Feedback & Explanation */}
      {isSubmitted && (
        <div className={`p-4 rounded-xl border space-y-1.5 animate-fade-in ${
          isCorrect
            ? 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-500/30 text-emerald-800 dark:text-emerald-200'
            : 'bg-[#EFE3D0] dark:bg-[#242825] border-[#E2D5C1] dark:border-[#2C312E] text-[#1D2421] dark:text-[#F4EBDD]'
        }`}>
          <div className="flex items-center space-x-1.5 font-bold text-xs font-mono uppercase">
            {isCorrect ? (
              <>
                <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                <span>Correct Answer! +25 Play Points</span>
              </>
            ) : (
              <>
                <HelpCircle className="w-4 h-4 text-[#E76F45] dark:text-[#E6A65D]" />
                <span>Insight • Correct: Option {String.fromCharCode(65 + q.correct)} ({q.options[q.correct]})</span>
              </>
            )}
          </div>
          <p className="text-xs text-[#5C6660] dark:text-[#F4EBDD]/85 leading-relaxed">
            {q.explanation}
          </p>
        </div>
      )}

      {/* Bottom Action */}
      {isSubmitted && (
        <div className="flex justify-end pt-2">
          <button
            type="button"
            onClick={handleNextQuestion}
            className="px-5 py-2.5 rounded-xl bg-[#253B35] hover:bg-[#1D2F2A] dark:bg-[#E76F45] dark:hover:bg-[#D45E34] text-white font-mono text-xs font-bold flex items-center space-x-2 transition-all shadow-sm"
          >
            <span>NEXT CHALLENGE</span>
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>
      )}
    </div>
  );
};

// ==========================================
// Sub-Component 4: Dynamic Personalized My Interests Section
// ==========================================

interface DynamicPersonalizedProps {
  selectedInterests: string[];
  onRoundComplete: (pts: number) => void;
  onOpenInterests: () => void;
}

const DynamicPersonalizedInterestsSection: React.FC<DynamicPersonalizedProps> = ({
  selectedInterests,
  onRoundComplete,
  onOpenInterests
}) => {
  const [activeInterestTab, setActiveInterestTab] = useState<string>(() => selectedInterests[0] || 'Gaming');

  // Keep active tab valid if user removes selected interests
  useEffect(() => {
    if (!selectedInterests.includes(activeInterestTab) && selectedInterests.length > 0) {
      setActiveInterestTab(selectedInterests[0]);
    }
  }, [selectedInterests, activeInterestTab]);

  // Persistent tracking of answered interest questions
  const [seenIds, setSeenIds] = useState<Set<string>>(() => {
    try {
      const stored = localStorage.getItem(`${ANSWERED_QUESTIONS_KEY}_interests`);
      if (stored) {
        const arr = JSON.parse(stored);
        if (Array.isArray(arr)) return new Set(arr);
      }
    } catch {}
    return new Set();
  });

  // Dynamic question pools per interest tag
  const [interestPools, setInterestPools] = useState<Record<string, PlayZoneQuestion[]>>(() => {
    const map: Record<string, PlayZoneQuestion[]> = {};
    AVAILABLE_INTERESTS.forEach((interest) => {
      const initial = INITIAL_INTEREST_QUESTION_POOL[interest] || [];
      map[interest] = [...initial].sort(() => Math.random() - 0.5);
    });
    return map;
  });

  const [currentIdx, setCurrentIdx] = useState(0);
  const [selectedOption, setSelectedOption] = useState<number | null>(null);
  const [isSubmitted, setIsSubmitted] = useState(false);
  const [score, setScore] = useState(0);
  const [isGeneratingAi, setIsGeneratingAi] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);

  // Request fresh AI questions for active interest
  const fetchFreshInterestQuestions = useCallback(async (putAtFront = false) => {
    setIsGeneratingAi(true);
    setAiError(null);
    try {
      const excludeIds = Array.from(seenIds);
      const res = await playZoneApi.generate({
        category: 'my-interests',
        interest: activeInterestTab,
        exclude_questions: excludeIds,
        num_questions: 3
      });

      if (res && Array.isArray(res.questions) && res.questions.length > 0) {
        const newQuestions = res.questions.map((n: PlayZoneQuestion) => ({
          ...n,
          interestTag: activeInterestTab,
          isAiGenerated: true
        }));

        setInterestPools((prev) => {
          const currentList = prev[activeInterestTab] || [];
          const existingIds = new Set(currentList.map((c) => c.id));
          const filteredNew = newQuestions.filter((n: PlayZoneQuestion) => !existingIds.has(n.id));

          return {
            ...prev,
            [activeInterestTab]: putAtFront
              ? [...filteredNew, ...currentList]
              : [...currentList, ...filteredNew]
          };
        });

        if (putAtFront) {
          setCurrentIdx(0);
          setSelectedOption(null);
          setIsSubmitted(false);
        }
      }
    } catch (e) {
      console.warn('PlayZone Interest AI fetch notice:', e);
      setAiError('AI interest questions are temporarily unavailable. Using built-in questions.');
    } finally {
      setIsGeneratingAi(false);
    }
  }, [activeInterestTab, seenIds]);

  // Automatically fetch fresh AI questions whenever the student changes active interest tab
  useEffect(() => {
    fetchFreshInterestQuestions(true);
  }, [activeInterestTab]);

  // Active pool for the selected tab
  const currentPool = useMemo(() => {
    const list = interestPools[activeInterestTab] || [];
    if (list.length > 0) return list;
    return INITIAL_INTEREST_QUESTION_POOL.Technology || [];
  }, [interestPools, activeInterestTab]);

  const q = currentPool[currentIdx % currentPool.length] || currentPool[0];

  const handleSelect = (idx: number) => {
    if (isSubmitted) return;
    setSelectedOption(idx);
    setIsSubmitted(true);

    // Save seen question ID in persistent storage
    setSeenIds((prev) => {
      const next = new Set(prev).add(q.id).add(q.question);
      try {
        localStorage.setItem(`${ANSWERED_QUESTIONS_KEY}_interests`, JSON.stringify(Array.from(next)));
      } catch {}
      return next;
    });

    const isCorrect = idx === q.correct;
    if (isCorrect) {
      setScore((s) => s + 1);
      onRoundComplete(25);
    } else {
      onRoundComplete(5);
    }
  };

  const handleNext = () => {
    setSelectedOption(null);
    setIsSubmitted(false);

    // Pick from unseen questions in active interest pool
    const unseen = currentPool
      .map((item, idx) => ({ item, idx }))
      .filter(({ item }) => !seenIds.has(item.id) && !seenIds.has(item.question));

    if (unseen.length > 0) {
      const pick = unseen[Math.floor(Math.random() * unseen.length)];
      setCurrentIdx(pick.idx);
      if (unseen.length <= 2) {
        fetchFreshInterestQuestions(false);
      }
    } else {
      fetchFreshInterestQuestions(true);
    }
  };

  const isCorrect = selectedOption !== null && selectedOption === q.correct;

  return (
    <div className="bg-white dark:bg-[#1C1F1D] border border-[#E2D5C1] dark:border-[#2C312E] rounded-2xl p-6 space-y-5 shadow-sm">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[#E2D5C1] dark:border-[#2C312E] pb-4">
        <div>
          <div className="flex items-center space-x-2">
            <span className="px-2 py-0.5 rounded-full bg-rose-500/10 text-rose-600 dark:text-rose-300 border border-rose-500/20 text-[10px] font-mono font-bold">
              MY INTERESTS ARENA
            </span>
            {q.isAiGenerated && (
              <span className="px-2 py-0.5 rounded-full bg-[#EFE3D0] dark:bg-[#242825] text-[#E76F45] dark:text-[#E6A65D] border border-[#E2D5C1] dark:border-[#2C312E] text-[10px] font-mono font-bold flex items-center space-x-1">
                <Sparkles className="w-2.5 h-2.5 text-[#E76F45] dark:text-[#E6A65D]" />
                <span>AI Generated</span>
              </span>
            )}
          </div>
          <h2 className="text-lg font-bold text-[#1D2421] dark:text-[#F4EBDD] mt-1">
            Custom Trivia for: {activeInterestTab}
          </h2>
        </div>

        <div className="flex items-center space-x-2">
          <button
            type="button"
            onClick={() => fetchFreshInterestQuestions(true)}
            disabled={isGeneratingAi}
            className="px-2.5 py-1.5 rounded-lg bg-[#EFE3D0] dark:bg-[#242825] hover:bg-[#E2D5C1] dark:hover:bg-[#242825]0/20 border border-[#E2D5C1] dark:border-[#2C312E] text-[#E76F45] dark:text-[#E6A65D] text-xs font-mono font-bold flex items-center space-x-1.5 transition-all disabled:opacity-50"
          >
            {isGeneratingAi ? (
              <>
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                <span>Generating...</span>
              </>
            ) : (
              <>
                <Sparkles className="w-3.5 h-3.5" />
                <span>✨ New AI {activeInterestTab} Trivia</span>
              </>
            )}
          </button>
          <button
            type="button"
            onClick={onOpenInterests}
            className="px-2.5 py-1.5 rounded-lg bg-[#EFE3D0] dark:bg-[#242825] hover:bg-[#EFE3D0] border border-[#E2D5C1] dark:border-[#2C312E] text-[#5C6660] dark:text-[#F4EBDD]/85 text-xs font-mono"
          >
            Edit Topics
          </button>
        </div>
      </div>

      {/* Sub-Tabs for Student's Chosen Interests */}
      <div className="flex flex-wrap items-center gap-1.5 pb-1">
        {selectedInterests.map((interest) => (
          <button
            key={interest}
            type="button"
            onClick={() => {
              setActiveInterestTab(interest);
              setCurrentIdx(0);
              setSelectedOption(null);
              setIsSubmitted(false);
            }}
            className={`px-3 py-1.5 rounded-lg text-xs font-mono font-bold transition-all ${
              activeInterestTab === interest
                ? 'bg-[#253B35] dark:bg-[#E76F45] text-white shadow-sm'
                : 'bg-[#EFE3D0] dark:bg-[#242825] text-[#5C6660] dark:text-[#F4EBDD]/85 border border-[#E2D5C1] dark:border-[#2C312E] hover:text-[#1D2421] dark:hover:text-white'
            }`}
          >
            {interest}
          </button>
        ))}
      </div>

      {aiError && (
        <StatePanel
          variant="unavailable"
          title="AI Interest Trivia Unavailable"
          message={aiError}
          actionLabel="Retry AI"
          onAction={() => fetchFreshInterestQuestions(true)}
        />
      )}

      {/* Question Card */}
      <div className="p-4 sm:p-5 rounded-xl bg-[#EFE3D0] dark:bg-[#242825] border border-[#E2D5C1] dark:border-[#2C312E] space-y-2">
        <div className="text-[11px] font-mono text-[#E76F45] dark:text-[#E6A65D] font-bold uppercase flex items-center justify-between">
          <span>TOPIC: {activeInterestTab}</span>
          <span className="text-[#5C6660] dark:text-[#A39B8E] font-normal">Score: {score}</span>
        </div>
        <h3 className="text-base sm:text-lg font-semibold text-[#1D2421] dark:text-[#F4EBDD] leading-relaxed">
          {q.question}
        </h3>
      </div>

      {/* Options List */}
      <div className="space-y-2.5">
        {q.options.map((option: string, idx: number) => {
          const isSelected = selectedOption === idx;
          const isOptionCorrect = idx === q.correct;

          let btnStyles = 'bg-[#EFE3D0] dark:bg-[#242825] border-[#E2D5C1] dark:border-[#2C312E] text-[#1D2421] dark:text-[#F4EBDD] hover:bg-[#EFE3D0] dark:hover:bg-[#242825]0/15 hover:border-[#E76F45]/60';
          if (isSubmitted) {
            if (isOptionCorrect) {
              btnStyles = 'bg-emerald-50 dark:bg-emerald-500/20 border-emerald-400 dark:border-emerald-500/50 text-emerald-800 dark:text-emerald-200';
            } else if (isSelected) {
              btnStyles = 'bg-rose-50 dark:bg-rose-500/20 border-rose-400 dark:border-rose-500/50 text-rose-800 dark:text-rose-200';
            } else {
              btnStyles = 'bg-[#EFE3D0]/50 dark:bg-[#242825]/40 border-[#E2D5C1]/50 dark:border-[#2C312E] text-[#5C6660] opacity-60';
            }
          }

          return (
            <button
              key={idx}
              type="button"
              disabled={isSubmitted}
              onClick={() => handleSelect(idx)}
              className={`w-full p-3.5 rounded-xl border text-left text-xs sm:text-sm font-medium transition-all duration-200 flex items-center justify-between ${btnStyles}`}
            >
              <div className="flex items-center space-x-3">
                <span className="w-6 h-6 rounded-lg bg-white dark:bg-[#1C1F1D] border border-[#E2D5C1] dark:border-[#2C312E] flex items-center justify-center font-mono text-xs font-bold text-[#5C6660] dark:text-[#A39B8E] shrink-0">
                  {String.fromCharCode(65 + idx)}
                </span>
                <span>{option}</span>
              </div>

              {isSubmitted && (
                <div className="shrink-0 ml-2">
                  {isOptionCorrect ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                  ) : isSelected ? (
                    <XCircle className="w-4 h-4 text-rose-600 dark:text-rose-400" />
                  ) : null}
                </div>
              )}
            </button>
          );
        })}
      </div>

      {/* Feedback */}
      {isSubmitted && (
        <div className={`p-4 rounded-xl border space-y-1.5 animate-fade-in ${
          isCorrect
            ? 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-500/30 text-emerald-800 dark:text-emerald-200'
            : 'bg-[#EFE3D0] dark:bg-[#242825] border-[#E2D5C1] dark:border-[#2C312E] text-[#1D2421] dark:text-[#F4EBDD]'
        }`}>
          <div className="flex items-center space-x-1.5 font-bold text-xs font-mono uppercase">
            {isCorrect ? (
              <>
                <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                <span>Well done! +25 Play Points</span>
              </>
            ) : (
              <>
                <HelpCircle className="w-4 h-4 text-[#E76F45] dark:text-[#E6A65D]" />
                <span>Correct: Option {String.fromCharCode(65 + q.correct)} ({q.options[q.correct]})</span>
              </>
            )}
          </div>
          <p className="text-xs text-[#5C6660] dark:text-[#F4EBDD]/85 leading-relaxed">
            {q.explanation}
          </p>
        </div>
      )}

      {isSubmitted && (
        <div className="flex justify-end pt-2">
          <button
            type="button"
            onClick={handleNext}
            className="px-5 py-2.5 rounded-xl bg-[#253B35] hover:bg-[#1D2F2A] dark:bg-[#E76F45] dark:hover:bg-[#D45E34] text-white font-mono text-xs font-bold flex items-center space-x-2 transition-all shadow-sm"
          >
            <span>NEXT TRIVIA</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
    </div>
  );
};
