import random
import logging
import hashlib
from typing import Dict, Any, List, Optional
from app.core.config import settings
from app.core.gemini_key_manager import GeminiKeyManager, build_genai_client
from app.services.ai_provider import safe_json_loads

logger = logging.getLogger(__name__)

# ============================================================================
# COMPREHENSIVE CURATED OFFLINE POOL (DIVERSE & NON-REPETITIVE)
# ============================================================================

CURATED_GK_POOL = [
    {
        "id": "gk-c-1",
        "category": "Geography",
        "question": "Which is the largest desert in the world by area?",
        "options": ["Sahara Desert", "Antarctic Desert", "Gobi Desert", "Arabian Desert"],
        "correct": 1,
        "hint": "Think polar! A desert is technically defined by low precipitation, not temperature.",
        "explanation": "The Antarctic Polar Desert is the largest desert on Earth, spanning over 14 million square kilometers."
    },
    {
        "id": "gk-c-2",
        "category": "Space",
        "question": "Which planet in our solar system has the most confirmed natural moons as of 2024?",
        "options": ["Jupiter", "Saturn", "Neptune", "Uranus"],
        "correct": 1,
        "hint": "Known for its magnificent planetary ring system.",
        "explanation": "Saturn leads with over 146 confirmed moons, following recent astronomical discoveries."
    },
    {
        "id": "gk-c-3",
        "category": "Science",
        "question": "What is the most abundant chemical element in the observable universe?",
        "options": ["Oxygen", "Helium", "Hydrogen", "Carbon"],
        "correct": 2,
        "hint": "It is the first element on the periodic table with atomic number 1.",
        "explanation": "Hydrogen accounts for roughly 75% of all normal baryonic matter in the cosmos."
    },
    {
        "id": "gk-c-4",
        "category": "Technology",
        "question": "In computer networking, what does the protocol acronym 'DNS' stand for?",
        "options": ["Data Network Server", "Dynamic Name Standard", "Domain Name System", "Digital Node Service"],
        "correct": 2,
        "hint": "It functions like the phonebook of the internet, translating domain names to IP addresses.",
        "explanation": "Domain Name System translates human-friendly URLs to numeric IP addresses."
    },
    {
        "id": "gk-c-5",
        "category": "Sports",
        "question": "In international football (soccer), which country has won the most FIFA Men's World Cup titles?",
        "options": ["Germany", "Argentina", "Italy", "Brazil"],
        "correct": 3,
        "hint": "The iconic Seleção who wear canary yellow jerseys.",
        "explanation": "Brazil holds the record with 5 FIFA World Cup victories (1958, 1962, 1970, 1994, 2002)."
    },
    {
        "id": "gk-c-6",
        "category": "History",
        "question": "Who was the first woman to win a Nobel Prize, and the only person to win in two scientific fields?",
        "options": ["Ada Lovelace", "Marie Curie", "Rosalind Franklin", "Dorothy Hodgkin"],
        "correct": 1,
        "hint": "She discovered radium and polonium.",
        "explanation": "Marie Curie won Nobel Prizes in Physics (1903) and Chemistry (1911)."
    },
    {
        "id": "gk-c-7",
        "category": "Oceanography",
        "question": "What is the deepest known oceanic trench on Earth?",
        "options": ["Puerto Rico Trench", "Java Trench", "Mariana Trench", "Tonga Trench"],
        "correct": 2,
        "hint": "The Challenger Deep is located at its southern end, dropping down almost 11 kilometers.",
        "explanation": "The Mariana Trench reaches a depth of approximately 10,994 meters (36,070 ft) in the western Pacific."
    },
    {
        "id": "gk-c-8",
        "category": "Inventions",
        "question": "Who is credited with inventing the World Wide Web in 1989 while working at CERN?",
        "options": ["Steve Jobs", "Tim Berners-Lee", "Vint Cerf", "Marc Andreessen"],
        "correct": 1,
        "hint": "A British scientist who released the first web browser and HTTP protocol.",
        "explanation": "Sir Tim Berners-Lee invented the World Wide Web in 1989 to facilitate automated information-sharing."
    },
    {
        "id": "gk-c-9",
        "category": "Biology",
        "question": "Which organelle is often referred to as the powerhouse of eukaryotic cells?",
        "options": ["Endoplasmic Reticulum", "Golgi Apparatus", "Mitochondria", "Ribosome"],
        "correct": 2,
        "hint": "Responsible for producing ATP via cellular respiration.",
        "explanation": "Mitochondria generate most of the chemical energy needed to power the cell's biochemical reactions."
    },
    {
        "id": "gk-c-10",
        "category": "Art & Culture",
        "question": "Which Dutch post-impressionist master painted 'The Starry Night' in 1889?",
        "options": ["Claude Monet", "Vincent van Gogh", "Pablo Picasso", "Rembrandt"],
        "correct": 1,
        "hint": "Painted from the east-facing window of his asylum room at Saint-Rémy-de-Provence.",
        "explanation": "Vincent van Gogh painted 'The Starry Night' depicting a swirling, turbulent night sky."
    },
    {
        "id": "gk-c-11",
        "category": "Astronomy",
        "question": "What type of astronomical object is Sagittarius A* at the center of the Milky Way?",
        "options": ["Pulsar", "Supermassive Black Hole", "Neutron Star", "Quasar"],
        "correct": 1,
        "hint": "Has a mass equivalent to approximately 4.3 million times that of our Sun.",
        "explanation": "Sagittarius A* is a supermassive black hole around which our entire galaxy rotates."
    },
    {
        "id": "gk-c-12",
        "category": "Geography",
        "question": "Which river is widely recognized as the longest river in South America and the largest by water discharge?",
        "options": ["Paraná River", "Amazon River", "Orinoco River", "Magdalena River"],
        "correct": 1,
        "hint": "Flows through dense tropical rainforests and discharges roughly 20% of the world's river flow.",
        "explanation": "The Amazon River carries more water than the next seven largest rivers combined."
    }
]

CURATED_STUDY_QUEST_POOL = [
    {
        "id": "sq-c-1",
        "topic": "Algorithm Analysis",
        "question": "What is the worst-case time complexity of searching for an element in a balanced Binary Search Tree (AVL / Red-Black)?",
        "options": ["O(1)", "O(log N)", "O(N)", "O(N log N)"],
        "correct": 1,
        "hint": "Balanced tree height remains proportional to the logarithm of the number of nodes.",
        "explanation": "Because balanced BSTs maintain a height of O(log N), lookup, insertion, and deletion always take O(log N)."
    },
    {
        "id": "sq-c-2",
        "topic": "Data Structures",
        "question": "Which data structure operates on a First-In, First-Out (FIFO) access policy?",
        "options": ["Stack", "Queue", "Max Heap", "Priority Queue"],
        "correct": 1,
        "hint": "Think of standing in a physical checkout line.",
        "explanation": "A Queue processes elements strictly FIFO: items added first are dequeued first."
    },
    {
        "id": "sq-c-3",
        "topic": "Computer Architecture",
        "question": "Which computer memory hierarchy level offers the fastest access latency for the processor?",
        "options": ["L1 CPU Cache", "Main RAM (DDR5)", "NVMe SSD Storage", "L3 Shared Cache"],
        "correct": 0,
        "hint": "Located physically closest inside the CPU execution core.",
        "explanation": "L1 CPU Cache is the fastest tier, with access times typically under ~1 nanosecond."
    },
    {
        "id": "sq-c-4",
        "topic": "Software Design",
        "question": "In object-oriented programming, what principle states that derived classes must be substitutable for their base classes?",
        "options": ["Single Responsibility Principle", "Open-Closed Principle", "Liskov Substitution Principle", "Dependency Inversion"],
        "correct": 2,
        "hint": "The 'L' in SOLID design principles.",
        "explanation": "Liskov Substitution Principle ensures subclasses extend base class behavior without violating contracts."
    },
    {
        "id": "sq-c-5",
        "topic": "Operating Systems",
        "question": "What condition occurs when two or more concurrent processes are unable to proceed because each is waiting for the other to release a lock?",
        "options": ["Thrashing", "Deadlock", "Starvation", "Context Switching"],
        "correct": 1,
        "hint": "Requires mutual exclusion, hold-and-wait, no preemption, and circular wait (Coffman conditions).",
        "explanation": "Deadlock is a state where concurrent threads are permanently blocked waiting for resources held by each other."
    },
    {
        "id": "sq-c-6",
        "topic": "Networking",
        "question": "At which layer of the OSI model does the TCP (Transmission Control Protocol) operate?",
        "options": ["Network Layer (Layer 3)", "Transport Layer (Layer 4)", "Data Link Layer (Layer 2)", "Session Layer (Layer 5)"],
        "correct": 1,
        "hint": "Responsible for end-to-end communication, packet ordering, and flow control.",
        "explanation": "TCP is a Transport Layer (Layer 4) protocol providing reliable, ordered delivery of byte streams."
    },
    {
        "id": "sq-c-7",
        "topic": "Algorithms",
        "question": "Which sorting algorithm achieves an optimal worst-case time complexity of O(N log N) using a divide-and-conquer paradigm?",
        "options": ["Bubble Sort", "Merge Sort", "Quick Sort with naive pivot", "Insertion Sort"],
        "correct": 1,
        "hint": "Divides the array in halves, recursively sorts them, and merges the sorted halves.",
        "explanation": "Merge Sort consistently guarantees O(N log N) time in all cases (best, average, and worst)."
    },
    {
        "id": "sq-c-8",
        "topic": "Database Systems",
        "question": "In relational databases, what does the 'I' in the ACID transaction properties represent?",
        "options": ["Integrity", "Isolation", "Immutability", "Indexing"],
        "correct": 1,
        "hint": "Ensures that concurrent execution of transactions results in a state equivalent to serial execution.",
        "explanation": "Isolation prevents transactions from interfering with one another while they are executing concurrently."
    }
]

CURATED_INTERESTS_POOL: Dict[str, List[Dict[str, Any]]] = {
    "Gaming": [
        {
            "id": "int-game-1",
            "question": "In Minecraft, which redstone component is used to introduce an adjustable signal tick delay?",
            "options": ["Redstone Comparator", "Redstone Repeater", "Observer Block", "Daylight Detector"],
            "correct": 1,
            "hint": "It can be toggled between 1 and 4 redstone ticks (0.1 to 0.4 seconds).",
            "explanation": "Redstone Repeaters amplify signals and introduce configurable delays of 1 to 4 ticks."
        },
        {
            "id": "int-game-2",
            "question": "Which legendary game designer created the original Mario, The Legend of Zelda, and Donkey Kong franchises?",
            "options": ["Hideo Kojima", "Shigeru Miyamoto", "Todd Howard", "Gabe Newell"],
            "correct": 1,
            "hint": "Longtime creative director and executive at Nintendo.",
            "explanation": "Shigeru Miyamoto revolutionized video gaming by designing Donkey Kong, Super Mario Bros, and The Legend of Zelda."
        },
        {
            "id": "int-game-3",
            "question": "What is the best-selling standalone video game of all time, with over 300 million copies sold?",
            "options": ["Grand Theft Auto V", "Minecraft", "Tetris (EA)", "Wii Sports"],
            "correct": 1,
            "hint": "A voxel sandbox game created originally by Markus 'Notch' Persson in 2011.",
            "explanation": "Minecraft holds the record as the best-selling video game in history with over 300 million units sold."
        },
        {
            "id": "int-game-4",
            "question": "In competitive esports, what does the acronym 'APM' measure for a player?",
            "options": ["Average Power Metric", "Actions Per Minute", "Attack Power Multiplier", "Automated Path Mechanism"],
            "correct": 1,
            "hint": "Frequently tracked in real-time strategy games like StarCraft II.",
            "explanation": "Actions Per Minute (APM) measures how many commands or clicks a pro player executes every minute."
        }
    ],
    "Cricket": [
        {
            "id": "int-crick-1",
            "question": "Who holds the record for scoring 100 international centuries in cricket history?",
            "options": ["Virat Kohli", "Ricky Ponting", "Sachin Tendulkar", "Brian Lara"],
            "correct": 2,
            "hint": "Affectionately known around the world as the 'Master Blaster'.",
            "explanation": "Sachin Tendulkar scored 51 Test centuries and 49 ODI centuries, totaling 100 international tons."
        },
        {
            "id": "int-crick-2",
            "question": "What is the maximum number of overs an individual bowler can deliver in a standard T20 international match?",
            "options": ["5 overs", "4 overs", "3 overs", "6 overs"],
            "correct": 1,
            "hint": "Exactly one-fifth of the 20-over innings.",
            "explanation": "In 20-over cricket, each bowler is restricted to a maximum allocation of 4 overs."
        },
        {
            "id": "int-crick-3",
            "question": "In cricket terminology, what is a delivery called that pitches on leg stump and spins away towards the off side for a right-handed batsman?",
            "options": ["Googly", "Leg Break", "Off Break", "Carrom Ball"],
            "correct": 1,
            "hint": "The standard stock delivery of a right-arm leg-spin bowler like Shane Warne.",
            "explanation": "A Leg Break turns from the leg side towards the off side away from a right-handed batsman."
        },
        {
            "id": "int-crick-4",
            "question": "Which historic cricket ground in London is traditionally celebrated as the 'Home of Cricket'?",
            "options": ["The Oval", "Edgbaston", "Lord's", "Old Trafford"],
            "correct": 2,
            "hint": "Home to the MCC and features the famous Father Time weather vane.",
            "explanation": "Lord's Cricket Ground in St John's Wood, London, was founded in 1814 and is known as the Home of Cricket."
        }
    ],
    "Football": [
        {
            "id": "int-foot-1",
            "question": "Which prestigious annual award is presented by France Football to the best performing player in the world?",
            "options": ["Golden Boot", "Ballon d'Or", "Puskás Award", "FIFA The Best"],
            "correct": 1,
            "hint": "Translates to 'Golden Ball' in French.",
            "explanation": "The Ballon d'Or is the sport's most esteemed individual trophy, established in 1956."
        },
        {
            "id": "int-foot-2",
            "question": "Which football club has won the UEFA Champions League / European Cup the most times in history?",
            "options": ["AC Milan", "Bayern Munich", "Real Madrid", "Liverpool"],
            "correct": 2,
            "hint": "The Spanish powerhouse having lifted the trophy 15 times.",
            "explanation": "Real Madrid leads European club football with a record 15 European Cup / Champions League titles."
        },
        {
            "id": "int-foot-3",
            "question": "What is the regulatory distance from the penalty spot to the goal line in association football?",
            "options": ["10 yards", "12 yards (36 feet)", "14 yards", "15 yards"],
            "correct": 1,
            "hint": "Exactly 11 meters or 12 yards.",
            "explanation": "The penalty spot is positioned exactly 12 yards (10.97 meters) from the midpoint between goalposts."
        }
    ],
    "Technology": [
        {
            "id": "int-tech-1",
            "question": "Who is widely recognized as the world's first computer programmer for writing an algorithm for the Analytical Engine?",
            "options": ["Alan Turing", "Ada Lovelace", "Grace Hopper", "Charles Babbage"],
            "correct": 1,
            "hint": "Daughter of Lord Byron, who collaborated with Charles Babbage in 1843.",
            "explanation": "Ada Lovelace recognized the engine could compute symbols and wrote the first Bernoulli algorithm."
        },
        {
            "id": "int-tech-2",
            "question": "What open-source operating system kernel did Linus Torvalds announce to the world in August 1991?",
            "options": ["FreeBSD", "Linux", "Minix", "GNU Hurd"],
            "correct": 1,
            "hint": "Its mascot is Tux the penguin.",
            "explanation": "Linus Torvalds released the Linux kernel in 1991 as a free alternative to Minix."
        },
        {
            "id": "int-tech-3",
            "question": "What semiconductor principle states that the number of transistors on a microchip doubles roughly every two years?",
            "options": ["Metcalfe's Law", "Moore's Law", "Amdahl's Law", "Shannon's Law"],
            "correct": 1,
            "hint": "Formulated by Intel co-founder Gordon Moore in 1965.",
            "explanation": "Moore's Law predicted the exponential growth of microchip density that powered modern computing."
        }
    ],
    "Space": [
        {
            "id": "int-space-1",
            "question": "Which NASA space telescope, launched on Christmas Day 2021, orbits around the Sun at the second Lagrange point (L2)?",
            "options": ["Hubble Space Telescope", "James Webb Space Telescope", "Spitzer Telescope", "Kepler Observatory"],
            "correct": 1,
            "hint": "It features an 18-segment gold-plated hexagonal beryllium primary mirror.",
            "explanation": "The James Webb Space Telescope (JWST) observes the early cosmos in deep infrared from 1.5M km away."
        },
        {
            "id": "int-space-2",
            "question": "What is the boundary around a black hole beyond which no light or information can escape called?",
            "options": ["Ergosphere", "Event Horizon", "Photon Sphere", "Accretion Disk"],
            "correct": 1,
            "hint": "The point of no return where escape velocity equals the speed of light.",
            "explanation": "The event horizon marks the mathematical threshold where gravity prevents even light from escaping."
        },
        {
            "id": "int-space-3",
            "question": "Which planet in our solar system has the highest surface temperature, despite not being closest to the Sun?",
            "options": ["Mercury", "Venus", "Mars", "Jupiter"],
            "correct": 1,
            "hint": "Has a runaway greenhouse effect driven by a dense carbon dioxide atmosphere.",
            "explanation": "Venus reaches scorching surface temperatures of about 465°C (870°F) due to thick CO2 cloud cover."
        }
    ],
    "Movies": [
        {
            "id": "int-mov-1",
            "question": "Which 1999 sci-fi classic introduced the bullet-time visual effect with characters Neo, Trinity, and Morpheus?",
            "options": ["Blade Runner", "The Matrix", "Inception", "Terminator 2"],
            "correct": 1,
            "hint": "Directed by the Wachowskis, exploring simulated reality.",
            "explanation": "The Matrix pioneered 360-degree virtual camera motion and bullet-time cinematography."
        },
        {
            "id": "int-mov-2",
            "question": "Who directed the 2014 epic sci-fi film 'Interstellar', exploring wormholes and gravitational time dilation near Gargantua?",
            "options": ["Denis Villeneuve", "Christopher Nolan", "Steven Spielberg", "Ridley Scott"],
            "correct": 1,
            "hint": "Also directed Inception, Oppenheimer, and The Dark Knight trilogy.",
            "explanation": "Christopher Nolan directed Interstellar, consulting theoretical physicist Kip Thorne for scientific accuracy."
        },
        {
            "id": "int-mov-3",
            "question": "Which film won the Academy Award for Best Picture in 2020, becoming the first non-English-language film in history to do so?",
            "options": ["Roma", "Parasite", "Crouching Tiger, Hidden Dragon", "Life is Beautiful"],
            "correct": 1,
            "hint": "A South Korean black comedy thriller directed by Bong Joon-ho.",
            "explanation": "Parasite made Oscars history in 2020 by winning both Best International Feature and Best Picture."
        }
    ],
    "Music": [
        {
            "id": "int-mus-1",
            "question": "In western music theory, how many semitones (half-steps) make up a standard musical octave?",
            "options": ["8", "10", "12", "14"],
            "correct": 2,
            "hint": "Count all the white and black keys from C to the next C on a piano.",
            "explanation": "An octave spans 12 semitones in 12-tone equal temperament tuning."
        },
        {
            "id": "int-mus-2",
            "question": "Which legendary rock band released the iconic 1973 album 'The Dark Side of the Moon'?",
            "options": ["Led Zeppelin", "Pink Floyd", "The Rolling Stones", "The Who"],
            "correct": 1,
            "hint": "Features the famous prism refracting a beam of light on its album cover.",
            "explanation": "Pink Floyd's 'The Dark Side of the Moon' remained on the Billboard charts for a record 900+ weeks."
        },
        {
            "id": "int-mus-3",
            "question": "What classical composer wrote his famous Symphony No. 9 ('Ode to Joy') while almost completely deaf?",
            "options": ["Wolfgang Amadeus Mozart", "Ludwig van Beethoven", "Johann Sebastian Bach", "Franz Schubert"],
            "correct": 1,
            "hint": "Premiered in Vienna in 1824.",
            "explanation": "Beethoven composed his Ninth Symphony in 1824 despite suffering from profound hearing loss."
        }
    ],
    "Animals": [
        {
            "id": "int-anim-1",
            "question": "Which marine mammal is the largest animal ever known to have lived on Earth?",
            "options": ["Sperm Whale", "Blue Whale", "Giant Megalodon", "Colossal Squid"],
            "correct": 1,
            "hint": "Can reach weights exceeding 150 metric tons and lengths over 30 meters.",
            "explanation": "The Blue Whale is larger than even the biggest sauropod dinosaurs in planetary history."
        },
        {
            "id": "int-anim-2",
            "question": "Which bird is the fastest member of the animal kingdom, reaching dive speeds exceeding 320 km/h (200 mph)?",
            "options": ["Golden Eagle", "Peregrine Falcon", "Cheetah", "Swift"],
            "correct": 1,
            "hint": "A bird of prey renowned for its high-speed hunting stoop.",
            "explanation": "The Peregrine Falcon reaches recorded diving speeds over 389 km/h (242 mph)."
        },
        {
            "id": "int-anim-3",
            "question": "How many hearts does an octopus possess to pump blood through its gills and body?",
            "options": ["1", "2", "3", "4"],
            "correct": 2,
            "hint": "Two branchial hearts pump blood through the gills, while one systemic heart circulates it to the body.",
            "explanation": "An octopus has 3 hearts: two pump blood to the gills, and the third circulates oxygenated blue hemocyanin blood."
        }
    ],
    "Science": [
        {
            "id": "int-sci-1",
            "question": "What is the speed of light in a vacuum (rounded to the nearest thousand km/s)?",
            "options": ["150,000 km/s", "300,000 km/s", "500,000 km/s", "1,000,000 km/s"],
            "correct": 1,
            "hint": "Exact constant c is 299,792,458 meters per second.",
            "explanation": "Light travels at approximately 300,000 kilometers per second in a vacuum."
        },
        {
            "id": "int-sci-2",
            "question": "What subatomic particle carries a negative electric charge?",
            "options": ["Proton", "Neutron", "Electron", "Positron"],
            "correct": 2,
            "hint": "Orbits the atomic nucleus in probabilistic electron clouds.",
            "explanation": "Electrons are fundamental leptons carrying an elementary charge of -1e."
        },
        {
            "id": "int-sci-3",
            "question": "What temperature on the Celsius scale corresponds to Absolute Zero (0 Kelvin)?",
            "options": ["-100.00°C", "-273.15°C", "-459.67°C", "-300.00°C"],
            "correct": 1,
            "hint": "The theoretical state where all thermodynamic motion ceases.",
            "explanation": "Absolute Zero is defined as exactly -273.15°C on the Celsius scale."
        }
    ],
    "Robotics": [
        {
            "id": "int-rob-1",
            "question": "In autonomous robotics and computer vision, what does the navigation acronym 'SLAM' stand for?",
            "options": ["Simultaneous Localization and Mapping", "Sensor Linkage and Motion", "System Level Action Matrix", "Synchronous Laser Angular Measurement"],
            "correct": 0,
            "hint": "The computational problem of constructing a map of an unknown environment while tracking location.",
            "explanation": "SLAM algorithms enable robots and self-driving cars to navigate unexplored spaces."
        },
        {
            "id": "int-rob-2",
            "question": "What sensory technology uses pulsed laser beams to measure distances and generate high-precision 3D point clouds?",
            "options": ["Sonar", "LiDAR", "Radar", "Infrared Photodiode"],
            "correct": 1,
            "hint": "Light Detection and Ranging, prominent on autonomous vehicle sensor roofs.",
            "explanation": "LiDAR measures the time of flight of laser pulses to create dense 3D representations of terrain."
        },
        {
            "id": "int-rob-3",
            "question": "What science fiction author introduced the famous 'Three Laws of Robotics' in his 1942 short story 'Runaround'?",
            "options": ["Arthur C. Clarke", "Isaac Asimov", "Philip K. Dick", "Ray Bradbury"],
            "correct": 1,
            "hint": "Author of the Foundation and Robot series.",
            "explanation": "Isaac Asimov formulated the Three Laws of Robotics to govern autonomous ethical behavior."
        }
    ]
}


class PlayZoneService:
    @classmethod
    def generate_playzone_content(
        cls,
        category: str,
        interest: Optional[str] = None,
        exclude_questions: Optional[List[str]] = None,
        num_questions: int = 3
    ) -> Dict[str, Any]:
        """
        Dynamically generates novel, high-quality PlayZone questions.
        Attempts Gemini generation first for infinite variety;
        seamlessly falls back to our rich, curated offline pool avoiding any excluded questions.
        """
        excluded_set = set(str(q).strip().lower() for q in (exclude_questions or []))
        
        # 1. Attempt Gemini Generation
        gemini_questions = cls._try_gemini_generation(category, interest, excluded_set, num_questions)
        if gemini_questions and len(gemini_questions) >= 1:
            for q in gemini_questions:
                cls._shuffle_question_options(q)
            return {
                "questions": gemini_questions,
                "category": category,
                "interest": interest,
                "source": "gemini"
            }

        # 2. Curated Pool Fallback
        fallback_questions = cls._select_from_curated_pool(category, interest, excluded_set, num_questions)
        for q in fallback_questions:
            cls._shuffle_question_options(q)
        return {
            "questions": fallback_questions,
            "category": category,
            "interest": interest,
            "source": "curated_pool"
        }

    @staticmethod
    def _shuffle_question_options(q: Dict[str, Any]) -> None:
        opts = list(q.get("options", []))
        c_idx = q.get("correct", 0)
        if opts and 0 <= c_idx < len(opts):
            correct_val = opts[c_idx]
            random.shuffle(opts)
            q["options"] = opts
            q["correct"] = opts.index(correct_val)


    @classmethod
    def _try_gemini_generation(
        cls,
        category: str,
        interest: Optional[str],
        excluded_set: set,
        num_questions: int
    ) -> Optional[List[Dict[str, Any]]]:
        api_key = settings.GEMINI_API_KEY
        client = None
        active_key_id = None
        try:
            client, active_key_id = GeminiKeyManager.get_client_and_id()
            if client is None and api_key and len(api_key.strip()) >= 10 and not api_key.startswith("dummy"):
                if not (GeminiKeyManager._initialized and GeminiKeyManager._keys):
                    client = build_genai_client(api_key.strip())
                    active_key_id = None
        except Exception:
            if api_key and len(api_key.strip()) >= 10 and not api_key.startswith("dummy"):
                try:
                    client = build_genai_client(api_key.strip())
                except Exception:
                    client = None
            active_key_id = None

        if client is None:
            return None

        try:
            from google.genai import types

            topic_desc = "General Knowledge (Geography, Science, History, Inventions, Arts)"
            if category == "study-quest":
                topic_desc = "Computer Science, Data Structures, Algorithms, System Design & Architecture"
            elif category == "my-interests" and interest:
                topic_desc = f"Fun, insightful trivia specifically about: {interest}"
            elif interest:
                topic_desc = f"Trivia about: {interest}"

            prompt = f"""
You are the AI game master for EduFlow Play Zone (a stress-free, non-graded cognitive recharge arena for students).
Generate {num_questions} fresh, intriguing, high-quality multiple choice trivia questions.
Topic: {topic_desc}

Requirements:
- Make questions unique, captivating, and varied.
- Avoid obvious or elementary questions. Focus on fascinating facts, clever reasoning, and lore.
- Provide 4 distinct, plausible options.
- 'correct': zero-indexed integer (0, 1, 2, or 3) indicating the correct answer.
- 'hint': a clever, non-giving clue (1 sentence).
- 'explanation': an interesting, clear explanation of why it is correct (1-2 sentences).
- 'category': short topic category name.
{f"- Do NOT generate questions related to these existing question texts or IDs: {list(excluded_set)[:10]}" if excluded_set else ""}

Return strictly a valid JSON object matching this schema:
{{
  "questions": [
    {{
      "id": "ai_gen_<unique_hash>",
      "category": "{interest or category}",
      "interestTag": "{interest or ''}",
      "question": "Question text here?",
      "options": ["Option A", "Option B", "Option C", "Option D"],
      "correct": 0,
      "hint": "Clue here",
      "explanation": "Why this is correct"
    }}
  ]
}}
"""

            models_to_try = list(dict.fromkeys(m for m in [settings.GEMINI_MODEL, "gemini-2.0-flash", "gemini-2.5-flash"] if m))
            response = None
            last_err = None
            for model_name in models_to_try:
                try:
                    response = client.models.generate_content(
                        model=model_name,
                        contents=prompt,
                        config=types.GenerateContentConfig(
                            response_mime_type="application/json",
                            temperature=0.85  # Higher temperature for diverse creative questions
                        )
                    )
                    if response and response.text:
                        break
                except Exception as model_err:
                    last_err = model_err
                    logger.warning("PlayZone Gemini model %s error: %s", model_name, type(model_err).__name__)
            if not response and last_err is not None:
                raise last_err

            if response and response.text:
                parsed = safe_json_loads(response.text)
                raw_list = parsed.get("questions") if isinstance(parsed, dict) else parsed
                if isinstance(raw_list, list) and len(raw_list) > 0:
                    cleaned = []
                    for i, q in enumerate(raw_list):
                        if not isinstance(q, dict):
                            continue
                        q_text = str(q.get("question", "")).strip()
                        opts = q.get("options")
                        if not q_text or not isinstance(opts, list) or len(opts) < 4:
                            continue
                        
                        # Generate hash ID
                        qid = q.get("id") or f"ai_gen_{hashlib.md5(q_text.encode('utf-8')).hexdigest()[:10]}"
                        c_idx = int(q.get("correct", 0))
                        if c_idx < 0 or c_idx >= len(opts):
                            c_idx = 0

                        cleaned.append({
                            "id": qid,
                            "category": q.get("category") or interest or category,
                            "topic": q.get("category") or interest or category,
                            "interestTag": q.get("interestTag") or interest or "Trivia",
                            "question": q_text,
                            "options": [str(o) for o in opts[:4]],
                            "correct": c_idx,
                            "hint": str(q.get("hint") or "Think about the foundational concepts."),
                            "explanation": str(q.get("explanation") or "Correct answer based on factual domain knowledge.")
                        })

                    if cleaned:
                        return cleaned
        except Exception as e:
            if active_key_id:
                try:
                    GeminiKeyManager.report_error(active_key_id, e)
                except Exception:
                    pass
            logger.warning("PlayZone Gemini generation error: %s", type(e).__name__)

        return None

    @classmethod
    def _select_from_curated_pool(
        cls,
        category: str,
        interest: Optional[str],
        excluded_set: set,
        num_questions: int
    ) -> List[Dict[str, Any]]:
        # Select pool
        candidate_pool: List[Dict[str, Any]] = []
        if category == "gk-arena":
            candidate_pool = list(CURATED_GK_POOL)
        elif category == "study-quest":
            candidate_pool = list(CURATED_STUDY_QUEST_POOL)
        elif category == "my-interests" and interest and interest in CURATED_INTERESTS_POOL:
            candidate_pool = list(CURATED_INTERESTS_POOL[interest])
        elif interest and interest in CURATED_INTERESTS_POOL:
            candidate_pool = list(CURATED_INTERESTS_POOL[interest])
        else:
            # Combine all pools if no specific pool found
            candidate_pool = list(CURATED_GK_POOL)

        # Filter out excluded questions
        available = [
            q for q in candidate_pool
            if q["id"].lower() not in excluded_set
            and q["question"].strip().lower() not in excluded_set
        ]

        # If everything was excluded, cycle back with fresh shuffle
        if not available:
            available = list(candidate_pool)

        random.shuffle(available)
        selected = available[:num_questions]
        
        # Tag each question with topic/interestTag
        results = []
        for q in selected:
            item = dict(q)
            if interest:
                item["interestTag"] = interest
            results.append(item)

        return results
